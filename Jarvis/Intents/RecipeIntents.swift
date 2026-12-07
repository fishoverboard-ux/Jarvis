import AppIntents
import Foundation
import SwiftData

/// Used by the "Save to Jarvis" shortcut in the share sheet: share a
/// YouTube video, Instagram post or recipe page and it lands in the recipe book.
struct SaveRecipeIntent: AppIntent {
    static let title: LocalizedStringResource = "Save Recipe from Link"
    static let description = IntentDescription("Reads a recipe from a web page, YouTube video or Instagram post and saves it in your Jarvis recipe book.")

    @Parameter(title: "Link", description: "The web address of the recipe, video or post.")
    var link: String

    init() {}

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let imported = try await RecipeImporter.importRecipe(from: link)
        let draft = RecipeDraft(imported: imported)
        let recipe = draft.save(into: Persistence.container.mainContext)
        let count = recipe.ingredients.count
        if count == 0 {
            return .result(dialog: "Saved \(recipe.title). I couldn't find the ingredients, so open Jarvis to add them.")
        }
        return .result(dialog: "Saved \(recipe.title) with \(count) ingredients to your recipe book.")
    }
}

/// "Hey Siri, what's for dinner in Jarvis?"
struct TodaysMealsIntent: AppIntent {
    static let title: LocalizedStringResource = "What's for Dinner"
    static let description = IntentDescription("Tells you what's on today's meal plan.")

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let calendar = JarvisCalendar.calendar
        let start = calendar.startOfDay(for: Date())
        let end = calendar.date(byAdding: .day, value: 1, to: start) ?? start
        let descriptor = FetchDescriptor<MealPlanEntry>(predicate: #Predicate { entry in
            entry.day >= start && entry.day < end
        })
        let entries = (try? Persistence.container.mainContext.fetch(descriptor)) ?? []
        guard !entries.isEmpty else {
            return .result(dialog: "There's nothing on the meal plan for today.")
        }
        let order = MealPlanEntry.mealTypes
        let sorted = entries.sorted { (order.firstIndex(of: $0.meal) ?? 9) < (order.firstIndex(of: $1.meal) ?? 9) }
        let parts = sorted.map { "\($0.displayTitle) for \($0.meal.lowercased())" }
        return .result(dialog: "Today it's \(ShoppingList.naturalList(parts)).")
    }
}
