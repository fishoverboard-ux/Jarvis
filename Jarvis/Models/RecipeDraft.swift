import Foundation
import SwiftData

/// An editable copy of a recipe, used by the add/edit screen.
struct RecipeDraft: Hashable, Identifiable {
    var id = UUID()
    var title = ""
    var sourceURL = ""
    var imageURL: String?
    var summary = ""
    var servings = ""
    var totalTime = ""
    var ingredientsText = ""
    var stepsText = ""
    var notes = ""
    var warning: String?

    init() {}

    init(imported: ImportedRecipe) {
        title = imported.title
        sourceURL = imported.sourceURL
        imageURL = imported.imageURL
        summary = imported.summary ?? ""
        servings = imported.servings ?? ""
        totalTime = imported.totalTime ?? ""
        ingredientsText = imported.ingredients.joined(separator: "\n")
        stepsText = imported.steps.joined(separator: "\n\n")
        notes = imported.notes ?? ""
        warning = imported.warning
    }

    init(recipe: Recipe) {
        title = recipe.title
        sourceURL = recipe.sourceURL ?? ""
        imageURL = recipe.imageURL
        summary = recipe.summary ?? ""
        servings = recipe.servings ?? ""
        totalTime = recipe.totalTime ?? ""
        ingredientsText = recipe.ingredients.joined(separator: "\n")
        stepsText = recipe.steps.joined(separator: "\n\n")
        notes = recipe.notes ?? ""
    }

    var ingredients: [String] {
        ingredientsText.components(separatedBy: "\n")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
    }

    var steps: [String] {
        stepsText.components(separatedBy: "\n")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
    }

    func apply(to recipe: Recipe) {
        recipe.title = title.nilIfEmpty ?? "Untitled recipe"
        recipe.sourceURL = sourceURL.nilIfEmpty
        recipe.imageURL = imageURL
        recipe.summary = summary.nilIfEmpty
        recipe.servings = servings.nilIfEmpty
        recipe.totalTime = totalTime.nilIfEmpty
        recipe.ingredients = ingredients
        recipe.steps = steps
        recipe.notes = notes.nilIfEmpty
    }

    @discardableResult
    func save(into context: ModelContext, existing: Recipe? = nil) -> Recipe {
        let recipe = existing ?? Recipe(title: title)
        apply(to: recipe)
        if existing == nil { context.insert(recipe) }
        try? context.save()
        return recipe
    }
}
