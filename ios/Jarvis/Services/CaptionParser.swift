import Foundation

/// Best-effort reader for recipes written in YouTube descriptions or
/// Instagram captions, e.g.
///
///     INGREDIENTS
///     - 200g pasta
///     METHOD
///     1. Boil the pasta...
enum CaptionParser {
    struct Result {
        var ingredients: [String] = []
        var steps: [String] = []
        var intro: [String] = []
    }

    private enum Section { case intro, ingredients, steps, ignore }

    private static let ingredientHeaders = ["ingredients", "ingredient list", "you'll need", "you will need",
                                            "what you need", "what you'll need", "shopping list", "for the recipe"]
    private static let stepHeaders = ["method", "instructions", "directions", "steps", "how to make",
                                      "how to", "preparation", "to make", "recipe steps", "cooking instructions"]
    private static let ignoreHeaders = ["notes", "tips", "equipment", "nutrition", "follow", "subscribe",
                                        "music", "timestamps", "chapters", "links", "find me", "socials",
                                        "shop", "affiliate", "my cookbook", "connect", "business enquiries"]

    static func parse(_ text: String) -> Result {
        var result = Result()
        var section = Section.intro
        let lines = text.replacingOccurrences(of: "\r", with: "")
            .components(separatedBy: "\n")
            .map { $0.trimmingCharacters(in: .whitespaces) }

        for line in lines where !line.isEmpty {
            if let header = headerKind(line) {
                section = header
                continue
            }
            if shouldSkip(line) { continue }

            switch section {
            case .ingredients:
                // "For the sauce:" style sub-headings are not ingredients.
                if line.hasSuffix(":") && line.count < 40 { continue }
                result.ingredients.append(stripBullet(line))
            case .steps:
                if line.hasSuffix(":") && line.count < 40 { continue }
                result.steps.append(stripStepNumber(stripBullet(line)))
            case .intro:
                if looksLikeStep(line) {
                    result.steps.append(stripStepNumber(stripBullet(line)))
                } else if looksLikeIngredient(line) {
                    result.ingredients.append(stripBullet(line))
                } else {
                    result.intro.append(line)
                }
            case .ignore:
                continue
            }
        }
        result.ingredients = result.ingredients.filter { !$0.isEmpty }
        result.steps = result.steps.filter { !$0.isEmpty }
        return result
    }

    private static func headerKind(_ line: String) -> Section? {
        guard line.count <= 40 else { return nil }
        let letters = line.lowercased()
            .unicodeScalars.filter { CharacterSet.letters.contains($0) || $0 == " " || $0 == "'" || $0 == "’" }
        let words = String(letters)
            .replacingOccurrences(of: "’", with: "'")
            .trimmingCharacters(in: .whitespaces)
        guard !words.isEmpty else { return nil }
        if ingredientHeaders.contains(where: { words.hasPrefix($0) }) { return .ingredients }
        if stepHeaders.contains(where: { words.hasPrefix($0) }) { return .steps }
        if ignoreHeaders.contains(where: { words.hasPrefix($0) }) { return .ignore }
        return nil
    }

    private static func shouldSkip(_ line: String) -> Bool {
        if line.hasPrefix("#") { return true }
        if line.range(of: "^\\d{1,2}:\\d{2}", options: .regularExpression) != nil { return true }
        if line.range(of: "^https?://\\S+$", options: .regularExpression) != nil { return true }
        return false
    }

    private static func looksLikeIngredient(_ line: String) -> Bool {
        guard line.count <= 90 else { return false }
        let body = stripBullet(line)
        if body.range(of: "^[0-9½¼¾⅓⅔⅛]", options: .regularExpression) != nil { return true }
        // Bulleted short lines (•, -, emoji) are usually ingredients.
        if let first = line.first, !(first.isLetter || first.isNumber), body.count <= 50 { return true }
        return false
    }

    private static func looksLikeStep(_ line: String) -> Bool {
        line.count > 15 && line.range(of: "^(step\\s*)?\\d+\\s*[\\.\\):]\\s+\\S", options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Drops bullets and emoji at the start of a line, keeping numbers.
    static func stripBullet(_ line: String) -> String {
        String(line.drop(while: { !($0.isLetter || $0.isNumber) })).trimmingCharacters(in: .whitespaces)
    }

    private static func stripStepNumber(_ line: String) -> String {
        line.replacingOccurrences(of: "^(step\\s*)?\\d+\\s*[\\.\\):]\\s*", with: "", options: [.regularExpression, .caseInsensitive])
    }
}
