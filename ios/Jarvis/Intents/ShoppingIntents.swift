import AppIntents
import Foundation

/// "Hey Siri, add to Jarvis" → "What would you like to add?" → "Milk and eggs".
/// Works for anything at all, including several items at once.
struct AddToShoppingListIntent: AppIntent {
    static let title: LocalizedStringResource = "Add to Shopping List"
    static let description = IntentDescription("Adds one or more things to your Jarvis shopping list.")

    @Parameter(title: "Items", requestValueDialog: IntentDialog("What would you like to add?"))
    var items: String

    init() {}

    init(items: String) {
        self.items = items
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let requested = ShoppingList.splitSpoken(items)
        let added = ShoppingList.add(requested)
        let message = ShoppingList.confirmation(added: added, requested: requested)
        return .result(dialog: "\(message)")
    }
}

/// "Hey Siri, add milk to Jarvis" in one breath, for everyday groceries
/// and anything you've added before.
struct AddGroceryIntent: AppIntent {
    static let title: LocalizedStringResource = "Add Grocery"
    static let description = IntentDescription("Adds a grocery item to your Jarvis shopping list.")

    @Parameter(title: "Item")
    var item: GroceryItemEntity

    init() {}

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let requested = [item.id]
        let added = ShoppingList.add(requested)
        let message = ShoppingList.confirmation(added: added, requested: requested)
        return .result(dialog: "\(message)")
    }
}

/// "Hey Siri, what's on my Jarvis list?"
/// Also returns the list as text, so it can be used in the Shortcuts app.
struct ReadShoppingListIntent: AppIntent {
    static let title: LocalizedStringResource = "Get Shopping List"
    static let description = IntentDescription("Reads out your Jarvis shopping list and returns it as text.")

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let items = ShoppingList.openItems()
        let text = ShoppingList.exportText(items)
        let spoken: String
        switch items.count {
        case 0: spoken = "Your shopping list is empty."
        case 1...12:
            spoken = "You've got \(items.count) thing\(items.count == 1 ? "" : "s") on your list: "
                + ShoppingList.naturalList(items.map { $0.name.lowercased() }) + "."
        default:
            let firstFew = items.prefix(8).map { $0.name.lowercased() }
            spoken = "You've got \(items.count) things on your list, including " + ShoppingList.naturalList(Array(firstFew)) + "."
        }
        return .result(value: text, dialog: "\(spoken)")
    }
}

/// Grocery names Siri can recognise inside a sentence.
struct GroceryItemEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Grocery Item"
    static let defaultQuery = GroceryItemQuery()

    let id: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(id)")
    }
}

struct GroceryItemQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [GroceryItemEntity] {
        identifiers.map { GroceryItemEntity(id: $0) }
    }

    func entities(matching string: String) async throws -> [GroceryItemEntity] {
        let typed = ShoppingList.clean(string)
        guard !typed.isEmpty else { return [] }
        let similar = GroceryCatalog.items
            .filter { $0.localizedCaseInsensitiveContains(typed) && $0.caseInsensitiveCompare(typed) != .orderedSame }
            .prefix(10)
            .map { GroceryItemEntity(id: $0) }
        return [GroceryItemEntity(id: typed)] + similar
    }

    func suggestedEntities() async throws -> [GroceryItemEntity] {
        GroceryHistory.suggestionNames().map { GroceryItemEntity(id: $0) }
    }
}
