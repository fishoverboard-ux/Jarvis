import Foundation
import SwiftData

/// Shared shopping list logic used by the app screens and by Siri.
@MainActor
enum ShoppingList {
    static var context: ModelContext { Persistence.container.mainContext }

    /// Adds items, skipping anything already on the list (not yet ticked).
    /// Returns the names that were actually added.
    @discardableResult
    static func add(_ names: [String], note: String? = nil, in context: ModelContext? = nil) -> [String] {
        let context = context ?? Self.context
        let descriptor = FetchDescriptor<ShoppingItem>(predicate: #Predicate { item in item.isDone == false })
        let existing = (try? context.fetch(descriptor)) ?? []
        var onList = Set(existing.map { key(for: $0.name) })
        var added: [String] = []
        for raw in names {
            let name = clean(raw)
            guard !name.isEmpty else { continue }
            let itemKey = key(for: name)
            guard !onList.contains(itemKey) else { continue }
            onList.insert(itemKey)
            context.insert(ShoppingItem(name: name, note: note))
            added.append(name)
        }
        try? context.save()
        if !added.isEmpty {
            GroceryHistory.remember(added)
        }
        return added
    }

    static func openItems(in context: ModelContext? = nil) -> [ShoppingItem] {
        let context = context ?? Self.context
        let descriptor = FetchDescriptor<ShoppingItem>(
            predicate: #Predicate { item in item.isDone == false },
            sortBy: [SortDescriptor(\.createdAt)]
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    /// Plain text version of the list, ready to paste into Claude on the Mac.
    static func exportText(_ items: [ShoppingItem]) -> String {
        guard !items.isEmpty else { return "My shopping list is empty." }
        var lines = ["My shopping list (from Jarvis):"]
        for item in items {
            if let note = item.note, !note.isEmpty {
                lines.append("- \(item.name) (for \(note))")
            } else {
                lines.append("- \(item.name)")
            }
        }
        return lines.joined(separator: "\n")
    }

    // MARK: - Text helpers

    /// Splits something spoken like "milk, eggs and bread" into separate items.
    nonisolated static func splitSpoken(_ text: String) -> [String] {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if GroceryCatalog.contains(trimmed) { return [clean(trimmed)] }
        var t = trimmed
        for separator in [" and ", " plus ", " & ", "&", ";", "\n"] {
            t = t.replacingOccurrences(of: separator, with: ",", options: .caseInsensitive)
        }
        return t.split(separator: ",").map { clean(String($0)) }.filter { !$0.isEmpty }
    }

    nonisolated static func clean(_ text: String) -> String {
        var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        t = t.trimmingCharacters(in: CharacterSet(charactersIn: ".,;:!?").union(.whitespacesAndNewlines))
        for prefix in ["some ", "a few ", "more "] where t.lowercased().hasPrefix(prefix) {
            t = String(t.dropFirst(prefix.count))
        }
        guard let first = t.first else { return "" }
        return first.uppercased() + t.dropFirst()
    }

    nonisolated static func key(for name: String) -> String {
        name.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Friendly sentence for Siri to say back.
    nonisolated static func confirmation(added: [String], requested: [String]) -> String {
        if added.isEmpty {
            if requested.isEmpty { return "I didn't catch anything to add." }
            return "\(naturalList(requested.map { $0.lowercased() })) \(requested.count == 1 ? "is" : "are") already on your list."
        }
        return "Added \(naturalList(added.map { $0.lowercased() })) to your shopping list."
    }

    nonisolated static func naturalList(_ items: [String]) -> String {
        switch items.count {
        case 0: return ""
        case 1: return items[0]
        default: return items.dropLast().joined(separator: ", ") + " and " + items[items.count - 1]
        }
    }
}
