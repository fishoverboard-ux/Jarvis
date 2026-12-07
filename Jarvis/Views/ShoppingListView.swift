import SwiftUI
import SwiftData
import AppIntents
import UIKit

struct ShoppingListView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \ShoppingItem.createdAt) private var items: [ShoppingItem]
    @State private var newItem = ""
    @State private var showCopied = false
    @State private var confirmClearAll = false
    @State private var showHelp = false
    @FocusState private var fieldFocused: Bool

    private var toBuy: [ShoppingItem] { items.filter { !$0.isDone } }
    private var inBasket: [ShoppingItem] {
        items.filter { $0.isDone }.sorted { ($0.doneAt ?? .distantPast) > ($1.doneAt ?? .distantPast) }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        TextField("Add an item…", text: $newItem)
                            .focused($fieldFocused)
                            .submitLabel(.done)
                            .onSubmit(addTyped)
                        Button(action: addTyped) {
                            Image(systemName: "plus.circle.fill").font(.title2)
                        }
                        .buttonStyle(.borderless)
                        .disabled(newItem.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }

                if items.isEmpty {
                    Section {
                        SiriHintView()
                    }
                }

                if !toBuy.isEmpty {
                    Section("To buy (\(toBuy.count))") {
                        ForEach(toBuy) { item in
                            ShoppingItemRow(item: item)
                        }
                        .onDelete { offsets in
                            let doomed = offsets.map { toBuy[$0] }
                            doomed.forEach { context.delete($0) }
                        }
                    }
                }

                if !inBasket.isEmpty {
                    Section {
                        ForEach(inBasket) { item in
                            ShoppingItemRow(item: item)
                        }
                        .onDelete { offsets in
                            let doomed = offsets.map { inBasket[$0] }
                            doomed.forEach { context.delete($0) }
                        }
                    } header: {
                        HStack {
                            Text("Got it (\(inBasket.count))")
                            Spacer()
                            Button("Clear") { clearTicked() }
                                .font(.caption.bold())
                        }
                    }
                }
            }
            .navigationTitle("Shopping list")
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        copyList()
                    } label: {
                        Label("Copy list", systemImage: "doc.on.doc")
                    }
                    .disabled(toBuy.isEmpty)

                    Menu {
                        ShareLink(item: ShoppingList.exportText(toBuy)) {
                            Label("Share list…", systemImage: "square.and.arrow.up")
                        }
                        Button {
                            copyList()
                        } label: {
                            Label("Copy list for Claude", systemImage: "doc.on.doc")
                        }
                        Button {
                            clearTicked()
                        } label: {
                            Label("Clear ticked items", systemImage: "checkmark.circle")
                        }
                        Button(role: .destructive) {
                            confirmClearAll = true
                        } label: {
                            Label("Clear whole list", systemImage: "trash")
                        }
                        Divider()
                        Button {
                            showHelp = true
                        } label: {
                            Label("Siri & Tesco help", systemImage: "questionmark.circle")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                }
            }
            .overlay(alignment: .bottom) {
                if showCopied {
                    Text("Copied. Paste it into Claude on your Mac.")
                        .font(.callout.bold())
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .background(.thinMaterial, in: Capsule())
                        .padding(.bottom, 12)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .confirmationDialog("Clear the whole shopping list?", isPresented: $confirmClearAll, titleVisibility: .visible) {
                Button("Clear everything", role: .destructive) {
                    items.forEach { context.delete($0) }
                }
            }
            .sheet(isPresented: $showHelp) {
                HelpView()
            }
        }
    }

    private func addTyped() {
        let names = ShoppingList.splitSpoken(newItem)
        ShoppingList.add(names, in: context)
        newItem = ""
        fieldFocused = true
    }

    private func clearTicked() {
        withAnimation {
            inBasket.forEach { context.delete($0) }
        }
    }

    private func copyList() {
        UIPasteboard.general.string = ShoppingList.exportText(toBuy)
        withAnimation { showCopied = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) {
            withAnimation { showCopied = false }
        }
    }
}

struct ShoppingItemRow: View {
    let item: ShoppingItem

    var body: some View {
        Button {
            withAnimation {
                item.isDone.toggle()
                item.doneAt = item.isDone ? Date() : nil
            }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: item.isDone ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(item.isDone ? Color.green : Color.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.name)
                        .strikethrough(item.isDone)
                        .foregroundStyle(item.isDone ? Color.secondary : Color.primary)
                    if let note = item.note, !note.isEmpty {
                        Text("for \(note)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

struct SiriHintView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("Your list is empty", systemImage: "cart")
                .font(.headline)
            Text("Type above, or just ask Siri:")
                .foregroundStyle(.secondary)
            Text("“Hey Siri, add milk to Jarvis”")
            Text("“Hey Siri, add to Jarvis” (then say anything)")
            Text("“Hey Siri, what's on my Jarvis list?”")
        }
        .font(.callout)
        .padding(.vertical, 4)
    }
}

struct HelpView: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section("Talking to Siri") {
                    Text("Siri always needs the word “Jarvis” in the sentence.")
                    Text("“Hey Siri, add milk to Jarvis” works in one go for everyday groceries and anything you've added before.")
                    Text("For anything else, say “Hey Siri, add to Jarvis”. Siri will ask what to add, and you can say several things, like “eggs, bread and bin bags”.")
                    Text("“Hey Siri, what's on my Jarvis list?” reads it back.")
                    Text("“Hey Siri, what's for dinner in Jarvis?” reads today's meal plan.")
                }
                Section("Getting the list into Tesco") {
                    Text("1. Tap the copy button at the top of the shopping list.")
                    Text("2. On your Mac, open Claude and paste (⌘V). Your iPhone and Mac share a clipboard when they use the same Apple ID with Bluetooth and Wi‑Fi on.")
                    Text("3. Ask Claude: “Add these to my Tesco basket.”")
                }
                Section("Saving recipes") {
                    Text("In the Recipes tab, tap + and paste a link to a recipe website, YouTube video or Instagram reel, or pick a saved video. Jarvis writes the recipe up for you.")
                    Text("Videos and reels need your Claude key: tap the gear on the Recipes tab.")
                    Text("To save straight from the Share button in other apps, set up the “Save to Jarvis” shortcut. The install guide explains how.")
                }
                Section {
                    ShortcutsLink()
                        .shortcutsLinkStyle(.automaticOutline)
                }
            }
            .navigationTitle("Help")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}
