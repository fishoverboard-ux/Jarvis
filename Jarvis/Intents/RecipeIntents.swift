import AppIntents
import Foundation
import SwiftData

/// Links waiting to be turned into recipes, handed over from the
/// "Save to Jarvis" shortcut in the Share menu.
@MainActor
final class PendingImport: ObservableObject {
    static let shared = PendingImport()
    @Published var request: ImportRequest?

    struct ImportRequest: Identifiable {
        let id = UUID()
        let link: String
    }
}

/// Used by the "Save to Jarvis" shortcut in the Share menu: share a
/// YouTube video, Instagram reel or recipe page and Jarvis opens and
/// writes up the recipe.
struct SaveRecipeIntent: AppIntent {
    static let title: LocalizedStringResource = "Save Recipe from Link"
    static let description = IntentDescription("Opens Jarvis and turns a recipe website, YouTube video or Instagram reel into a recipe in your recipe book.")
    static let openAppWhenRun = true

    @Parameter(title: "Link", description: "The web address of the recipe, video or post.")
    var link: String

    init() {}

    @MainActor
    func perform() async throws -> some IntentResult {
        PendingImport.shared.request = .init(link: link)
        return .result()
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
