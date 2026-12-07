import Foundation

/// A recipe read from a link, before it is saved.
struct ImportedRecipe: Sendable {
    var title: String = ""
    var summary: String?
    var ingredients: [String] = []
    var steps: [String] = []
    var servings: String?
    var totalTime: String?
    var imageURL: String?
    var sourceURL: String
    /// Shown to the user when Jarvis had to guess.
    var warning: String?

    init(sourceURL: String) {
        self.sourceURL = sourceURL
    }

    var isEmpty: Bool { ingredients.isEmpty && steps.isEmpty }
}

enum RecipeImportError: LocalizedError {
    case noLink
    case couldNotDownload

    var errorDescription: String? {
        switch self {
        case .noLink: return "That doesn't look like a link. Copy the link from the share button and paste it here."
        case .couldNotDownload: return "Jarvis couldn't open that page. Check your internet connection, or add the recipe by hand."
        }
    }
}

enum RecipeImporter {
    private static let safariUserAgent =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
    /// Instagram only shares post captions with link-preview robots.
    private static let previewUserAgent = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"

    private static let socialHosts = ["youtube.com", "youtu.be", "instagram.com", "tiktok.com", "facebook.com",
                                      "fb.watch", "twitter.com", "x.com", "pinterest.", "patreon.com", "amazon.",
                                      "amzn.", "linktr.ee", "spotify.com", "apple.com", "threads.net", "snapchat.com"]

    static func firstLink(in text: String) -> URL? {
        if let url = HTMLTools.links(in: text).first { return url }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.contains(" "), trimmed.contains("."), let url = URL(string: "https://" + trimmed) { return url }
        return nil
    }

    static func importRecipe(from text: String) async throws -> ImportedRecipe {
        guard let url = firstLink(in: text) else { throw RecipeImportError.noLink }
        let host = url.host?.lowercased() ?? ""
        if host.contains("youtube.com") || host.contains("youtu.be") {
            return try await importYouTube(url)
        }
        if host.contains("instagram.com") || host.contains("tiktok.com") || host.contains("facebook.com") {
            return try await importSocialPost(url)
        }
        return try await importWebPage(url)
    }

    // MARK: - Recipe blogs

    static func importWebPage(_ url: URL) async throws -> ImportedRecipe {
        let html = try await fetch(url)
        if var recipe = JSONLDRecipeParser.parse(html: html, sourceURL: url.absoluteString) {
            if recipe.imageURL == nil { recipe.imageURL = HTMLTools.meta("og:image", in: html) }
            return recipe
        }
        var recipe = ImportedRecipe(sourceURL: url.absoluteString)
        recipe.title = HTMLTools.meta("og:title", in: html) ?? HTMLTools.title(in: html) ?? "Untitled recipe"
        recipe.imageURL = HTMLTools.meta("og:image", in: html)
        let description = HTMLTools.meta("og:description", in: html) ?? HTMLTools.meta("description", in: html) ?? ""
        let parsed = CaptionParser.parse(description)
        recipe.ingredients = parsed.ingredients
        recipe.steps = parsed.steps
        recipe.summary = description.isEmpty ? nil : description
        recipe.warning = "This page doesn't have a standard recipe card, so Jarvis couldn't read it fully. Please check and fill in the ingredients and steps."
        return recipe
    }

    // MARK: - YouTube

    static func importYouTube(_ original: URL) async throws -> ImportedRecipe {
        let url = normalisedYouTubeURL(original)
        // The cookies skip YouTube's UK/EU cookie consent page.
        let html = try await fetch(url, cookies: "SOCS=CAI; CONSENT=YES+1")
        var recipe = ImportedRecipe(sourceURL: original.absoluteString)
        recipe.title = HTMLTools.meta("og:title", in: html) ?? HTMLTools.title(in: html)?.replacingOccurrences(of: " - YouTube", with: "") ?? "YouTube recipe"
        recipe.imageURL = HTMLTools.meta("og:image", in: html)

        var description = ""
        if let raw = HTMLTools.firstMatch("\"shortDescription\":\"((?:[^\"\\\\]|\\\\.)*)\"", in: html),
           let decoded = decodeJSONString(raw) {
            description = decoded
        } else {
            description = HTMLTools.meta("og:description", in: html) ?? ""
        }
        return await finish(recipe, caption: description, platform: "video description")
    }

    private static func normalisedYouTubeURL(_ url: URL) -> URL {
        let host = url.host?.lowercased() ?? ""
        var videoID: String?
        if host.contains("youtu.be") {
            videoID = url.pathComponents.dropFirst().first
        } else if url.path.hasPrefix("/shorts/") || url.path.hasPrefix("/live/") {
            videoID = url.pathComponents.dropFirst(2).first
        }
        if let videoID, let watch = URL(string: "https://www.youtube.com/watch?v=\(videoID)") {
            return watch
        }
        return url
    }

    private static func decodeJSONString(_ raw: String) -> String? {
        guard let data = "\"\(raw)\"".data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])) as? String
    }

    // MARK: - Instagram / TikTok / Facebook

    static func importSocialPost(_ url: URL) async throws -> ImportedRecipe {
        let html = try await fetch(url, userAgent: previewUserAgent)
        var recipe = ImportedRecipe(sourceURL: url.absoluteString)
        recipe.imageURL = HTMLTools.meta("og:image", in: html)
        var caption = HTMLTools.meta("og:description", in: html) ?? HTMLTools.meta("description", in: html) ?? ""
        // Instagram format: `123 likes, 4 comments - user on 1 May 2025: "caption"`
        if let range = caption.range(of: ": \"") ?? caption.range(of: ": “") {
            caption = String(caption[range.upperBound...])
            caption = caption.trimmingCharacters(in: CharacterSet(charactersIn: "\"”. ").union(.whitespacesAndNewlines))
        }
        let firstLine = caption.components(separatedBy: "\n").first { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        let ogTitle = HTMLTools.meta("og:title", in: html)
        recipe.title = shortTitle(from: firstLine) ?? ogTitle ?? "Saved recipe"
        return await finish(recipe, caption: caption, platform: "post")
    }

    private static func shortTitle(from line: String?) -> String? {
        guard let line else { return nil }
        var title = CaptionParser.stripBullet(line)
        if let cut = title.firstIndex(where: { ".!?\n".contains($0) }) { title = String(title[..<cut]) }
        title = title.trimmingCharacters(in: .whitespaces)
        if title.count > 70 { title = String(title.prefix(67)) + "…" }
        return title.isEmpty ? nil : title
    }

    // MARK: - Shared

    /// Reads the caption, and if it links to a written recipe, uses that instead.
    private static func finish(_ start: ImportedRecipe, caption: String, platform: String) async -> ImportedRecipe {
        var recipe = start
        let parsed = CaptionParser.parse(caption)
        recipe.ingredients = parsed.ingredients
        recipe.steps = parsed.steps
        recipe.summary = parsed.intro.prefix(3).joined(separator: "\n").nilIfEmpty

        // Many creators link to the full written recipe on their blog.
        if parsed.ingredients.count < 3 {
            let candidates = HTMLTools.links(in: caption).filter { link in
                let host = link.host?.lowercased() ?? ""
                return !socialHosts.contains { host.contains($0) }
            }
            for link in candidates.prefix(3) {
                if let html = try? await fetch(link),
                   var linked = JSONLDRecipeParser.parse(html: html, sourceURL: start.sourceURL),
                   !linked.ingredients.isEmpty {
                    linked.imageURL = linked.imageURL ?? start.imageURL
                    linked.summary = [linked.summary, "Written recipe: \(link.absoluteString)"].compactMap { $0 }.joined(separator: "\n\n")
                    return linked
                }
            }
        }

        if recipe.ingredients.isEmpty {
            recipe.warning = "Jarvis couldn't find a list of ingredients in this \(platform). Add them below, and they'll be ready for your shopping list."
            if recipe.summary == nil, !caption.isEmpty { recipe.summary = String(caption.prefix(1500)) }
        } else {
            recipe.warning = "Jarvis read this from the \(platform), so give it a quick check."
        }
        return recipe
    }

    private static func fetch(_ url: URL, userAgent: String = safariUserAgent, cookies: String? = nil) async throws -> String {
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("en-GB,en;q=0.9", forHTTPHeaderField: "Accept-Language")
        request.setValue("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", forHTTPHeaderField: "Accept")
        if let cookies { request.setValue(cookies, forHTTPHeaderField: "Cookie") }
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw RecipeImportError.couldNotDownload
        }
        if let http = response as? HTTPURLResponse, !(200..<400).contains(http.statusCode) {
            throw RecipeImportError.couldNotDownload
        }
        return String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
    }
}

extension String {
    var nilIfEmpty: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
