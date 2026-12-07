import Foundation
import SwiftData

@Model
final class Recipe {
    var title: String = ""
    var sourceURL: String?
    var imageURL: String?
    var summary: String?
    var servings: String?
    var totalTime: String?
    var ingredients: [String] = []
    var steps: [String] = []
    var notes: String?
    var createdAt: Date = Date()

    @Relationship(deleteRule: .cascade, inverse: \MealPlanEntry.recipe)
    var mealPlanEntries: [MealPlanEntry]? = []

    init(title: String) {
        self.title = title
        self.createdAt = Date()
    }

    var sourceHost: String? {
        guard let sourceURL, let host = URL(string: sourceURL)?.host else { return nil }
        return host.replacingOccurrences(of: "www.", with: "")
    }
}
