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

    /// The whole recipe as plain text, for sharing or printing.
    var plainText: String {
        var parts = [title]
        let meta = [servings.map { "Serves: \($0)" }, totalTime.map { "Time: \($0)" }].compactMap { $0 }
        if !meta.isEmpty { parts.append(meta.joined(separator: " · ")) }
        if let summary { parts.append(summary) }
        parts.append("INGREDIENTS\n" + ingredients.map { $0.hasSuffix(":") ? "\n\($0)" : "• \($0)" }.joined(separator: "\n"))
        parts.append("METHOD\n" + steps.enumerated().map { "\($0.offset + 1). \($0.element)" }.joined(separator: "\n"))
        if let notes { parts.append("NOTES\n\(notes)") }
        if let sourceURL { parts.append(sourceURL) }
        return parts.joined(separator: "\n\n")
    }

    var sourceHost: String? {
        guard let sourceURL, let host = URL(string: sourceURL)?.host else { return nil }
        return host.replacingOccurrences(of: "www.", with: "")
    }
}
