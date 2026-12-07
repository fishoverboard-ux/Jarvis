import SwiftUI
import SwiftData

struct RecipeDetailView: View {
    @Bindable var recipe: Recipe
    @State private var ingredientBatch: IngredientBatch?
    @State private var editing: RecipeDraft?
    @State private var planning = false

    var body: some View {
        List {
            Section {
                if recipe.imageURL != nil {
                    RecipeImage(urlString: recipe.imageURL)
                        .frame(height: 220)
                        .frame(maxWidth: .infinity)
                        .clipped()
                        .listRowInsets(EdgeInsets())
                }
                VStack(alignment: .leading, spacing: 8) {
                    Text(recipe.title)
                        .font(.title2.bold())
                    HStack(spacing: 16) {
                        if let servings = recipe.servings {
                            Label(servings, systemImage: "person.2")
                        }
                        if let time = recipe.totalTime {
                            Label(time, systemImage: "clock")
                        }
                    }
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    if let source = recipe.sourceURL, let url = URL(string: source) {
                        Link(destination: url) {
                            Label("Open original (\(recipe.sourceHost ?? "link"))", systemImage: "safari")
                                .font(.subheadline)
                        }
                    }
                }
                .padding(.vertical, 4)
            }

            Section {
                Button {
                    ingredientBatch = IngredientBatch(recipes: [recipe])
                } label: {
                    Label("Add ingredients to shopping list", systemImage: "cart.badge.plus")
                        .font(.headline)
                }
                .disabled(recipe.ingredients.isEmpty)
                Button {
                    planning = true
                } label: {
                    Label("Add to meal plan", systemImage: "calendar.badge.plus")
                }
            }

            if let summary = recipe.summary {
                Section("About") {
                    Text(summary).font(.callout)
                }
            }

            Section("Ingredients (\(recipe.ingredients.count))") {
                if recipe.ingredients.isEmpty {
                    Text("No ingredients yet. Tap Edit to add them.")
                        .foregroundStyle(.secondary)
                }
                ForEach(Array(recipe.ingredients.enumerated()), id: \.offset) { _, ingredient in
                    if ingredient.trimmingCharacters(in: .whitespaces).hasSuffix(":") {
                        Text(ingredient).font(.subheadline.bold()).padding(.top, 4)
                    } else {
                        Label {
                            Text(ingredient)
                        } icon: {
                            Image(systemName: "circle.fill").font(.system(size: 6))
                        }
                    }
                }
            }

            Section("Method") {
                if recipe.steps.isEmpty {
                    Text("No steps yet. Tap Edit to add them.")
                        .foregroundStyle(.secondary)
                }
                ForEach(Array(recipe.steps.enumerated()), id: \.offset) { index, step in
                    HStack(alignment: .top, spacing: 12) {
                        Text("\(index + 1)")
                            .font(.headline)
                            .foregroundStyle(.teal)
                            .frame(minWidth: 20)
                        Text(step)
                    }
                    .padding(.vertical, 2)
                }
            }

            if let notes = recipe.notes {
                Section("My notes") {
                    Text(notes)
                }
            }
        }
        .navigationTitle(recipe.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ShareLink(item: recipe.plainText) {
                    Image(systemName: "square.and.arrow.up")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Edit") {
                    editing = RecipeDraft(recipe: recipe)
                }
            }
        }
        .sheet(item: $ingredientBatch) { batch in
            IngredientPickerView(batch: batch)
        }
        .sheet(item: $editing) { draft in
            NavigationStack {
                RecipeEditView(draft: draft, existing: recipe)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { editing = nil }
                        }
                    }
            }
        }
        .sheet(isPresented: $planning) {
            PlanRecipeSheet(recipe: recipe)
        }
    }
}

/// Ingredients from one or more recipes, waiting to go on the shopping list.
struct IngredientBatch: Identifiable {
    struct Line: Identifiable {
        let id = UUID()
        let text: String
        let recipeTitle: String
    }

    let id = UUID()
    let title: String
    let lines: [Line]

    init(recipes: [Recipe], title: String? = nil) {
        self.title = title ?? recipes.first?.title ?? "Ingredients"
        self.lines = recipes.flatMap { recipe in
            recipe.ingredients
                .filter { !$0.trimmingCharacters(in: .whitespaces).hasSuffix(":") }
                .map { Line(text: $0, recipeTitle: recipe.title) }
        }
    }
}

/// Lets you untick things you already have before adding to the list.
struct IngredientPickerView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    let batch: IngredientBatch
    @State private var selected: Set<UUID>
    @State private var includeAmounts = true
    @State private var resultMessage: String?

    init(batch: IngredientBatch) {
        self.batch = batch
        _selected = State(initialValue: Set(batch.lines.map(\.id)))
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Toggle("Include amounts (e.g. 200g)", isOn: $includeAmounts)
                } footer: {
                    Text("Untick anything you've already got in the cupboard.")
                }
                Section {
                    ForEach(batch.lines) { line in
                        Button {
                            if selected.contains(line.id) {
                                selected.remove(line.id)
                            } else {
                                selected.insert(line.id)
                            }
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: selected.contains(line.id) ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(selected.contains(line.id) ? Color.teal : Color.secondary)
                                    .font(.title3)
                                VStack(alignment: .leading) {
                                    Text(display(line.text))
                                    if Set(batch.lines.map(\.recipeTitle)).count > 1 {
                                        Text(line.recipeTitle).font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                                Spacer()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                } header: {
                    HStack {
                        Text("\(selected.count) of \(batch.lines.count) selected")
                        Spacer()
                        Button(selected.count == batch.lines.count ? "None" : "All") {
                            if selected.count == batch.lines.count {
                                selected.removeAll()
                            } else {
                                selected = Set(batch.lines.map(\.id))
                            }
                        }
                        .font(.caption.bold())
                    }
                }
            }
            .navigationTitle(batch.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .safeAreaInset(edge: .bottom) {
                Button {
                    addSelected()
                } label: {
                    Text(resultMessage ?? "Add \(selected.count) to shopping list")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .disabled(selected.isEmpty || resultMessage != nil)
                .padding()
                .background(.bar)
            }
        }
    }

    private func display(_ text: String) -> String {
        includeAmounts ? text : IngredientText.shoppingName(text)
    }

    private func addSelected() {
        let chosen = batch.lines.filter { selected.contains($0.id) }
        var added = 0
        for (recipeTitle, lines) in Dictionary(grouping: chosen, by: \.recipeTitle) {
            added += ShoppingList.add(lines.map { display($0.text) }, note: recipeTitle, in: context).count
        }
        let skipped = chosen.count - added
        resultMessage = skipped > 0
            ? "Added \(added) (\(skipped) already on list)"
            : "Added \(added) to your list"
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
            dismiss()
        }
    }
}

enum IngredientText {
    private static let units = "g|kg|grams?|ml|l|litres?|liters?|tbsp|tbs|tablespoons?|tsp|teaspoons?|cups?|oz|ounces?|lbs?|pounds?|pinch(?:es)?|handfuls?|cloves?|tins?|cans?|packs?|packets?|bunch(?:es)?|slices?|sprigs?|sticks?|knobs?|large|medium|small|heaped|level|x"

    /// "200g plain flour, sifted" → "Plain flour"
    static func shoppingName(_ text: String) -> String {
        var t = text
        // Leading amounts like "200g", "1 ½ tbsp", "2-3", "1/2 cup".
        let amount = "^(?:\\s*(?:[0-9½¼¾⅓⅔⅛.,/\\-–]+|(?:\(units))\\b\\.?))+\\s*(?:of\\s+)?"
        t = t.replacingOccurrences(of: amount, with: "", options: [.regularExpression, .caseInsensitive])
        // Drop anything in brackets and preparation notes after a comma.
        t = t.replacingOccurrences(of: "\\([^)]*\\)", with: "", options: .regularExpression)
        if let comma = t.firstIndex(of: ",") { t = String(t[..<comma]) }
        t = t.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let first = t.first else { return text }
        return first.uppercased() + t.dropFirst()
    }
}
