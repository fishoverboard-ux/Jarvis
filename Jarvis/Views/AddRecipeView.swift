import SwiftUI
import SwiftData
import PhotosUI
import CoreTransferable
import UniformTypeIdentifiers

struct AddRecipeView: View {
    @Environment(\.dismiss) private var dismiss
    var startingLink: String? = nil
    @State private var link = ""
    @State private var isLoading = false
    @State private var status = ""
    @State private var errorMessage: String?
    @State private var draft: RecipeDraft?
    @State private var videoItem: PhotosPickerItem?
    @State private var showSettings = false
    @State private var hasKey = APIKeyStore.hasKey

    var body: some View {
        NavigationStack {
            Form {
                if !hasKey {
                    Section {
                        Button {
                            showSettings = true
                        } label: {
                            Label("Set up Jarvis to watch videos for you", systemImage: "sparkles")
                        }
                    } footer: {
                        Text("Add your Claude key once, and Jarvis can listen to videos and read reels to write recipes. Without it, only recipe websites work fully.")
                    }
                }

                if isLoading {
                    Section {
                        HStack(spacing: 12) {
                            ProgressView()
                            Text(status.isEmpty ? "Working…" : status)
                        }
                        .padding(.vertical, 6)
                    } footer: {
                        Text("Videos can take a minute. Keep Jarvis open.")
                    }
                } else {
                    Section {
                        TextField("Paste a link here", text: $link, axis: .vertical)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        PasteButton(payloadType: String.self) { strings in
                            if let first = strings.first {
                                link = first
                                Task { await importLink() }
                            }
                        }
                        Button("Get recipe") {
                            Task { await importLink() }
                        }
                        .disabled(link.trimmingCharacters(in: .whitespaces).isEmpty)
                    } header: {
                        Text("From a link")
                    } footer: {
                        Text("Recipe websites, YouTube videos and Instagram reels. In the other app tap Share, then Copy Link.")
                    }

                    Section {
                        PhotosPicker(selection: $videoItem, matching: .videos) {
                            Label("Choose a video from Photos", systemImage: "video")
                        }
                    } footer: {
                        Text("For reels you've saved, or a screen recording of a recipe video.")
                    }
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage).foregroundStyle(.red)
                    }
                }

                if !isLoading {
                    Section {
                        Button("Type a recipe in myself") {
                            draft = RecipeDraft()
                        }
                    }
                }
            }
            .navigationTitle("New recipe")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .navigationDestination(item: $draft) { startingDraft in
                RecipeEditView(draft: startingDraft, existing: nil) {
                    dismiss()
                }
            }
            .sheet(isPresented: $showSettings, onDismiss: { hasKey = APIKeyStore.hasKey }) {
                SettingsView()
            }
            .onChange(of: videoItem) {
                guard let item = videoItem else { return }
                videoItem = nil
                Task { await importVideo(item) }
            }
            .task {
                if let startingLink, link.isEmpty {
                    link = startingLink
                    await importLink()
                }
            }
        }
    }

    @MainActor
    private func importLink() async {
        await run {
            try await RecipeImporter.importRecipe(from: link) { message in status = message }
        }
    }

    @MainActor
    private func importVideo(_ item: PhotosPickerItem) async {
        await run {
            status = "Opening the video…"
            guard let movie = try await item.loadTransferable(type: PickedMovie.self) else {
                throw RecipeImportError.nothingFound
            }
            defer { try? FileManager.default.removeItem(at: movie.url) }
            return try await RecipeImporter.importVideoFile(movie.url) { message in status = message }
        }
    }

    @MainActor
    private func run(_ work: () async throws -> ImportedRecipe) async {
        guard !isLoading else { return }
        isLoading = true
        errorMessage = nil
        status = ""
        defer { isLoading = false }
        do {
            let imported = try await work()
            draft = RecipeDraft(imported: imported)
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

/// A video picked from Photos, copied somewhere Jarvis can read it.
struct PickedMovie: Transferable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { movie in
            SentTransferredFile(movie.url)
        } importing: { received in
            let ext = received.file.pathExtension.isEmpty ? "mov" : received.file.pathExtension
            let copy = FileManager.default.temporaryDirectory
                .appendingPathComponent(UUID().uuidString)
                .appendingPathExtension(ext)
            try FileManager.default.copyItem(at: received.file, to: copy)
            return PickedMovie(url: copy)
        }
    }
}

struct RecipeEditView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @State var draft: RecipeDraft
    let existing: Recipe?
    var onSaved: () -> Void = {}

    var body: some View {
        Form {
            if let warning = draft.warning {
                Section {
                    Label(warning, systemImage: "exclamationmark.triangle")
                        .font(.callout)
                        .foregroundStyle(.orange)
                }
            }
            Section("Recipe") {
                TextField("Name", text: $draft.title)
                    .font(.headline)
                TextField("Serves (e.g. 4)", text: $draft.servings)
                TextField("Time (e.g. 45 mins)", text: $draft.totalTime)
                TextField("Link", text: $draft.sourceURL)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            }
            Section {
                TextEditor(text: $draft.ingredientsText)
                    .frame(minHeight: 160)
            } header: {
                Text("Ingredients")
            } footer: {
                Text("One ingredient per line.")
            }
            Section {
                TextEditor(text: $draft.stepsText)
                    .frame(minHeight: 200)
            } header: {
                Text("Method")
            } footer: {
                Text("One step per line.")
            }
            Section("About") {
                TextEditor(text: $draft.summary)
                    .frame(minHeight: 60)
            }
            Section("My notes") {
                TextEditor(text: $draft.notes)
                    .frame(minHeight: 60)
            }
        }
        .navigationTitle(existing == nil ? "Check recipe" : "Edit recipe")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Save") {
                    draft.save(into: context, existing: existing)
                    if existing == nil {
                        onSaved()
                    } else {
                        dismiss()
                    }
                }
                .bold()
                .disabled(draft.title.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
    }
}
