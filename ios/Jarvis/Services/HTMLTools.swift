import Foundation

/// Small helpers for pulling text out of web pages.
enum HTMLTools {
    static func matches(_ pattern: String, in text: String, options: NSRegularExpression.Options = [.caseInsensitive, .dotMatchesLineSeparators]) -> [[String?]] {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: options) else { return [] }
        let range = NSRange(text.startIndex..., in: text)
        return regex.matches(in: text, options: [], range: range).map { match in
            (0..<match.numberOfRanges).map { index in
                guard let r = Range(match.range(at: index), in: text) else { return nil }
                return String(text[r])
            }
        }
    }

    static func firstMatch(_ pattern: String, in text: String) -> String? {
        matches(pattern, in: text).first.flatMap { $0.count > 1 ? $0[1] : nil }
    }

    /// Value of a <meta property="..." content="..."> or <meta name="..." content="..."> tag.
    static func meta(_ key: String, in html: String) -> String? {
        for tag in matches("<meta\\b[^>]*>", in: html) {
            guard let tagText = tag.first ?? nil else { continue }
            var attributes: [String: String] = [:]
            for attr in matches("([a-zA-Z_:-]+)\\s*=\\s*(\"([^\"]*)\"|'([^']*)')", in: tagText) {
                guard attr.count > 4, let name = attr[1] else { continue }
                attributes[name.lowercased()] = attr[3] ?? attr[4] ?? ""
            }
            let tagKey = attributes["property"] ?? attributes["name"] ?? attributes["itemprop"]
            if tagKey?.lowercased() == key.lowercased(), let content = attributes["content"], !content.isEmpty {
                return decodeEntities(content)
            }
        }
        return nil
    }

    static func title(in html: String) -> String? {
        firstMatch("<title[^>]*>(.*?)</title>", in: html).map { clean($0) }
    }

    /// Removes tags, decodes entities and tidies whitespace.
    static func clean(_ text: String) -> String {
        var t = text.replacingOccurrences(of: "<br\\s*/?>", with: "\n", options: [.regularExpression, .caseInsensitive])
        t = t.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
        t = decodeEntities(t)
        t = t.replacingOccurrences(of: "[ \\t\\u00A0]+", with: " ", options: .regularExpression)
        return t.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func decodeEntities(_ text: String) -> String {
        guard text.contains("&") else { return text }
        var result = ""
        var index = text.startIndex
        while index < text.endIndex {
            if text[index] == "&",
               let semicolon = text[index...].prefix(12).firstIndex(of: ";") {
                let entity = String(text[text.index(after: index)..<semicolon])
                if let decoded = decodeEntity(entity) {
                    result += decoded
                    index = text.index(after: semicolon)
                    continue
                }
            }
            result.append(text[index])
            index = text.index(after: index)
        }
        return result
    }

    private static let namedEntities: [String: String] = [
        "amp": "&", "quot": "\"", "apos": "'", "lt": "<", "gt": ">", "nbsp": " ",
        "frac12": "½", "frac14": "¼", "frac34": "¾", "deg": "°", "ndash": "–", "mdash": "—",
        "rsquo": "’", "lsquo": "‘", "rdquo": "”", "ldquo": "“", "hellip": "…", "pound": "£",
        "eacute": "é", "egrave": "è", "times": "×", "frac13": "⅓", "frac23": "⅔",
    ]

    private static func decodeEntity(_ entity: String) -> String? {
        if entity.hasPrefix("#x") || entity.hasPrefix("#X") {
            guard let value = UInt32(entity.dropFirst(2), radix: 16), let scalar = Unicode.Scalar(value) else { return nil }
            return String(Character(scalar))
        }
        if entity.hasPrefix("#") {
            guard let value = UInt32(entity.dropFirst()), let scalar = Unicode.Scalar(value) else { return nil }
            return String(Character(scalar))
        }
        return namedEntities[entity.lowercased()]
    }

    /// Every http(s) link in a piece of text.
    static func links(in text: String) -> [URL] {
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return [] }
        let range = NSRange(text.startIndex..., in: text)
        return detector.matches(in: text, options: [], range: range).compactMap { $0.url }
            .filter { $0.scheme == "http" || $0.scheme == "https" }
    }
}
