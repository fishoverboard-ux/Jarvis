import Foundation
import SwiftData

/// One shared database for the app and for Siri / Shortcuts actions.
enum Persistence {
    static let container: ModelContainer = {
        let schema = Schema([ShoppingItem.self, Recipe.self, MealPlanEntry.self])
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: false)
        do {
            return try ModelContainer(for: schema, configurations: [configuration])
        } catch {
            fatalError("Jarvis could not open its data: \(error)")
        }
    }()
}
