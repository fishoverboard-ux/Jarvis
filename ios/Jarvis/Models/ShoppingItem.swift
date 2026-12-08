import Foundation
import SwiftData

@Model
final class ShoppingItem {
    var name: String = ""
    /// Where the item came from, e.g. the recipe title.
    var note: String?
    var isDone: Bool = false
    var createdAt: Date = Date()
    var doneAt: Date?

    init(name: String, note: String? = nil) {
        self.name = name
        self.note = note
        self.createdAt = Date()
    }
}
