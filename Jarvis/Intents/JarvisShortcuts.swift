import AppIntents

/// The sentences Siri understands. Siri always needs the app's name
/// ("Jarvis") somewhere in the sentence.
struct JarvisShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddGroceryIntent(),
            phrases: [
                "Add \(\.$item) to \(.applicationName)",
                "Add \(\.$item) to my \(.applicationName) list",
                "Add \(\.$item) to the \(.applicationName) list",
                "Add \(\.$item) to my \(.applicationName) shopping list",
                "Tell \(.applicationName) to add \(\.$item)",
                "Tell \(.applicationName) to add \(\.$item) to my shopping list",
                "Ask \(.applicationName) to add \(\.$item)",
                "Put \(\.$item) on my \(.applicationName) list",
                "\(.applicationName) add \(\.$item)",
            ],
            shortTitle: "Add Grocery",
            systemImageName: "cart.badge.plus"
        )
        AppShortcut(
            intent: AddToShoppingListIntent(),
            phrases: [
                "Add to \(.applicationName)",
                "Add to my \(.applicationName) list",
                "Add to my \(.applicationName) shopping list",
                "Add something to \(.applicationName)",
                "Add something to my \(.applicationName) list",
                "Tell \(.applicationName) to add something",
                "Tell \(.applicationName) to add to my shopping list",
                "\(.applicationName) add to my shopping list",
                "Update my \(.applicationName) shopping list",
            ],
            shortTitle: "Add to List",
            systemImageName: "cart"
        )
        AppShortcut(
            intent: ReadShoppingListIntent(),
            phrases: [
                "What's on my \(.applicationName) list",
                "What's on my \(.applicationName) shopping list",
                "Read my \(.applicationName) list",
                "Read my \(.applicationName) shopping list",
                "Ask \(.applicationName) what's on my shopping list",
                "Get my \(.applicationName) shopping list",
            ],
            shortTitle: "Shopping List",
            systemImageName: "list.bullet"
        )
        AppShortcut(
            intent: TodaysMealsIntent(),
            phrases: [
                "What's for dinner in \(.applicationName)",
                "Ask \(.applicationName) what's for dinner",
                "What's on the \(.applicationName) meal plan",
                "What's on my \(.applicationName) meal plan today",
            ],
            shortTitle: "Today's Meals",
            systemImageName: "fork.knife"
        )
        AppShortcut(
            intent: SaveRecipeIntent(),
            phrases: [
                "Save a recipe to \(.applicationName)",
                "Save recipe in \(.applicationName)",
            ],
            shortTitle: "Save Recipe",
            systemImageName: "book"
        )
    }

    static let shortcutTileColor: ShortcutTileColor = .teal
}
