import Foundation
import SwiftData

@Model
final class MealPlanEntry {
    /// Start of the day this meal is planned for.
    var day: Date = Date()
    var meal: String = "Dinner"
    var customTitle: String?
    var recipe: Recipe?
    var createdAt: Date = Date()

    init(day: Date, meal: String = "Dinner", recipe: Recipe? = nil, customTitle: String? = nil) {
        self.day = JarvisCalendar.calendar.startOfDay(for: day)
        self.meal = meal
        self.recipe = recipe
        self.customTitle = customTitle
        self.createdAt = Date()
    }

    var displayTitle: String {
        recipe?.title ?? customTitle ?? "Meal"
    }

    static let mealTypes = ["Breakfast", "Lunch", "Dinner"]
}

enum JarvisCalendar {
    /// UK style calendar: weeks start on Monday.
    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = Locale(identifier: "en_GB")
        calendar.firstWeekday = 2
        return calendar
    }()

    static func weekStart(for date: Date) -> Date {
        calendar.dateInterval(of: .weekOfYear, for: date)?.start ?? calendar.startOfDay(for: date)
    }

    static func days(inWeekStarting start: Date) -> [Date] {
        (0..<7).compactMap { calendar.date(byAdding: .day, value: $0, to: start) }
    }
}
