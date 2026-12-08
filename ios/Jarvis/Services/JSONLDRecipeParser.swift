import Foundation

/// Reads the hidden "recipe card" data (schema.org Recipe) that most
/// recipe blogs include for Google.
enum JSONLDRecipeParser {
    static func parse(html: String, sourceURL: String) -> ImportedRecipe? {
        let blocks = HTMLTools.matches("<script[^>]*application/ld\\+json[^>]*>(.*?)</script>", in: html)
        for block in blocks {
            guard block.count > 1, var json = block[1] else { continue }
            json = json.replacingOccurrences(of: "\n", with: " ")
                .replacingOccurrences(of: "\r", with: " ")
                .replacingOccurrences(of: "\t", with: " ")
            guard let data = json.data(using: .utf8),
                  let object = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]),
                  let node = findRecipe(in: object) else { continue }
            return makeRecipe(from: node, sourceURL: sourceURL)
        }
        return nil
    }

    private static func findRecipe(in object: Any) -> [String: Any]? {
        if let dict = object as? [String: Any] {
            if isRecipeType(dict["@type"]) { return dict }
            for key in ["@graph", "mainEntity", "mainEntityOfPage", "itemListElement"] {
                if let child = dict[key], let found = findRecipe(in: child) { return found }
            }
        } else if let array = object as? [Any] {
            for child in array {
                if let found = findRecipe(in: child) { return found }
            }
        }
        return nil
    }

    private static func isRecipeType(_ value: Any?) -> Bool {
        if let s = value as? String { return s.lowercased().hasSuffix("recipe") }
        if let array = value as? [Any] { return array.contains { isRecipeType($0) } }
        return false
    }

    private static func makeRecipe(from node: [String: Any], sourceURL: String) -> ImportedRecipe {
        var recipe = ImportedRecipe(sourceURL: sourceURL)
        recipe.title = text(node["name"]) ?? text(node["headline"]) ?? "Untitled recipe"
        recipe.summary = text(node["description"])
        recipe.ingredients = strings(node["recipeIngredient"] ?? node["ingredients"])
        recipe.steps = instructions(node["recipeInstructions"])
        recipe.servings = servings(node["recipeYield"])
        recipe.totalTime = duration(text(node["totalTime"]))
            ?? combinedDuration(text(node["prepTime"]), text(node["cookTime"]))
        recipe.imageURL = image(node["image"])
        return recipe
    }

    // MARK: - Field readers

    private static func text(_ value: Any?) -> String? {
        if let s = value as? String {
            let cleaned = HTMLTools.clean(s)
            return cleaned.isEmpty ? nil : cleaned
        }
        if let n = value as? NSNumber { return n.stringValue }
        if let array = value as? [Any] { return array.lazy.compactMap { text($0) }.first }
        if let dict = value as? [String: Any] { return text(dict["text"] ?? dict["name"] ?? dict["@value"]) }
        return nil
    }

    private static func strings(_ value: Any?) -> [String] {
        if let array = value as? [Any] { return array.compactMap { text($0) } }
        if let s = text(value) {
            return s.components(separatedBy: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        }
        return []
    }

    private static func instructions(_ value: Any?) -> [String] {
        if let s = value as? String {
            return HTMLTools.clean(s).components(separatedBy: "\n")
                .map { $0.trimmingCharacters(in: .whitespaces) }
                .filter { !$0.isEmpty }
        }
        if let array = value as? [Any] {
            return array.flatMap { instructions($0) }
        }
        if let dict = value as? [String: Any] {
            if let items = dict["itemListElement"] {
                var steps: [String] = []
                if let name = text(dict["name"]) { steps.append("— \(name) —") }
                steps += instructions(items)
                return steps
            }
            if let t = text(dict["text"]) ?? text(dict["name"]) { return [t] }
        }
        return []
    }

    private static func servings(_ value: Any?) -> String? {
        if let array = value as? [Any] {
            // Often ["4", "4 servings"]: prefer the more descriptive one.
            let options = array.compactMap { text($0) }
            return options.max { $0.count < $1.count }
        }
        return text(value)
    }

    private static func image(_ value: Any?) -> String? {
        if let s = value as? String { return s }
        if let array = value as? [Any] { return array.lazy.compactMap { image($0) }.first }
        if let dict = value as? [String: Any] { return image(dict["url"] ?? dict["contentUrl"]) }
        return nil
    }

    // MARK: - Durations like "PT1H30M"

    static func minutes(_ iso: String?) -> Int? {
        guard let iso, iso.uppercased().hasPrefix("P") else { return nil }
        let parts = HTMLTools.matches("(\\d+)\\s*([DHMS])", in: iso.uppercased())
        var total = 0
        for part in parts {
            guard part.count > 2, let number = part[1].flatMap({ Int($0) }), let unit = part[2] else { continue }
            switch unit {
            case "D": total += number * 1440
            case "H": total += number * 60
            case "M": total += number
            default: break
            }
        }
        return total > 0 ? total : nil
    }

    static func duration(_ iso: String?) -> String? {
        minutes(iso).map(format)
    }

    private static func combinedDuration(_ a: String?, _ b: String?) -> String? {
        let total = (minutes(a) ?? 0) + (minutes(b) ?? 0)
        return total > 0 ? format(total) : nil
    }

    static func format(_ minutes: Int) -> String {
        let hours = minutes / 60
        let mins = minutes % 60
        switch (hours, mins) {
        case (0, _): return "\(mins) mins"
        case (_, 0): return hours == 1 ? "1 hr" : "\(hours) hrs"
        default: return "\(hours) hr \(mins) mins"
        }
    }
}
