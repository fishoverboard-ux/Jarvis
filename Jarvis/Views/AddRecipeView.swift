import SwiftUI
import SwiftData

struct AddRecipeView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var link = ""
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var draft: RecipeDraft?

    var body: some View {
        NavigationStack {
            Form {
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
                    Button {
                        Task { await importLink() }
                    } label: {
                        HStack {
                            Text("Get recipe")
                            if isLoading {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .disabled(isLoading || link.trimmingCharacters(in: .whitespaces).isEmpty)
                } header: {
                    Text("From a link")
                } footer: {
                    Text("Works with recipe websites, YouTube videos and Instagram posts. In the other app, tap Share then Copy Link, and come back here.")
                }

                if let errorMessage {
                    Section {
                        Text(errorMessage).foregroundStyle(.red)
                    }
                }

                Section {
                    Button("Type a recipe in myself") {
                        draft = RecipeDraft()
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
        }
    }

    @MainActor
    private func importLink() async {
        guard !isLoading else { return }
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            let imported = try await RecipeImporter.importRecipe(from: link)
            draft = RecipeDraft(imported: imported)
        } catch {
            errorMessage = error.localizedDescription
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
