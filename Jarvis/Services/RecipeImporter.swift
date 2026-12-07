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
    var notes: String?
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
    case nothingFound

    var errorDescription: String? {
        switch self {
        case .noLink: return "That doesn't look like a link. Copy the link from the share button and paste it here."
        case .couldNotDownload: return "Jarvis couldn't open that link. Check your internet connection and try again."
        case .nothingFound: return "Jarvis couldn't see anything in that post. If it's a private account, save the video to Photos and choose it instead."
        }
    }
}

/// Status updates while importing, e.g. "Listening to the video…"
typealias ImportProgress = @MainActor (String) -> Void

enum RecipeImporter {
    private static let safariUserAgent =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
    /// Instagram only shares post captions and video links with link-preview robots.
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

    static func importRecipe(from text: String, progress: @escaping ImportProgress = { _ in }) async throws -> ImportedRecipe {
        guard let url = firstLink(in: text) else { throw RecipeImportError.noLink }
        let host = url.host?.lowercased() ?? ""
        if host.contains("youtube.com") || host.contains("youtu.be") {
            return try await importYouTube(url, progress: progress)
        }
        if host.contains("instagram.com") || host.contains("tiktok.com") || host.contains("facebook.com") {
            return try await importSocialPost(url, progress: progress)
        }
        return try await importWebPage(url, progress: progress)
    }

    /// A video saved to Photos or Files (e.g. a downloaded reel or a screen recording).
    static func importVideoFile(_ fileURL: URL, progress: @escaping ImportProgress = { _ in }) async throws -> ImportedRecipe {
        guard APIKeyStore.hasKey else { throw ClaudeRecipeError.noKey }
        var evidence = RecipeEvidence(sourceURL: "", kind: "video")
        await progress("Looking through the video…")
        evidence.images = await VideoAnalyzer.frames(from: fileURL)
        await progress("Listening to the video…")
        evidence.transcript = await VideoAnalyzer.transcript(from: fileURL)
        await progress("Writing up the recipe…")
        var recipe = try await ClaudeRecipeWriter.write(evidence)
        recipe.sourceURL = ""
        return recipe
    }

    // MARK: - Recipe websites

    static func importWebPage(_ url: URL, progress: @escaping ImportProgress) async throws -> ImportedRecipe {
        await progress("Opening the page…")
        let html = try await fetch(url)
        // Most recipe sites include the exact recipe card: use it word for word.
        if var recipe = JSONLDRecipeParser.parse(html: html, sourceURL: url.absoluteString), !recipe.ingredients.isEmpty {
            if recipe.imageURL == nil { recipe.imageURL = HTMLTools.meta("og:image", in: html) }
            return recipe
        }
        let title = HTMLTools.meta("og:title", in: html) ?? HTMLTools.title(in: html)
        let image = HTMLTools.meta("og:image", in: html)
        if APIKeyStore.hasKey {
            var evidence = RecipeEvidence(sourceURL: url.absoluteString, kind: "recipe website")
            evidence.title = title
            evidence.pageText = pageText(from: html)
            evidence.imageURL = image
            await progress("Writing up the recipe…")
            return try await ClaudeRecipeWriter.write(evidence)
        }
        var recipe = ImportedRecipe(sourceURL: url.absoluteString)
        recipe.title = title ?? "Untitled recipe"
        recipe.imageURL = image
        let description = HTMLTools.meta("og:description", in: html) ?? HTMLTools.meta("description", in: html) ?? ""
        let parsed = CaptionParser.parse(description)
        recipe.ingredients = parsed.ingredients
        recipe.steps = parsed.steps
        recipe.summary = description.nilIfEmpty
        recipe.warning = ClaudeRecipeError.noKey.errorDescription
        return recipe
    }

    /// Readable text of a page, without menus, scripts and adverts' code.
    static func pageText(from html: String) -> String {
        var t = html
        for tag in ["script", "style", "noscript", "svg", "nav", "header", "footer", "form", "iframe"] {
            t = t.replacingOccurrences(of: "<\(tag)\\b[^>]*>.*?</\(tag)>", with: " ", options: [.regularExpression, .caseInsensitive])
        }
        t = t.replacingOccurrences(of: "<(br|/p|/li|/h[1-6]|/div|/tr)\\b[^>]*>", with: "\n", options: [.regularExpression, .caseInsensitive])
        t = HTMLTools.clean(t)
        t = t.replacingOccurrences(of: "\\n\\s*\\n+", with: "\n", options: .regularExpression)
        return String(t.prefix(60_000))
    }

    // MARK: - YouTube

    static func importYouTube(_ original: URL, progress: @escaping ImportProgress) async throws -> ImportedRecipe {
        let url = normalisedYouTubeURL(original)
        await progress("Opening the video…")
        // The cookies skip YouTube's UK/EU cookie consent page.
        let html = try await fetch(url, cookies: "SOCS=CAI; CONSENT=YES+1")
        let title = HTMLTools.meta("og:title", in: html)
            ?? HTMLTools.title(in: html)?.replacingOccurrences(of: " - YouTube", with: "")
        let thumbnail = HTMLTools.meta("og:image", in: html)

        var description = ""
        if let raw = HTMLTools.firstMatch("\"shortDescription\":\"((?:[^\"\\\\]|\\\\.)*)\"", in: html),
           let decoded = decodeJSONString(raw) {
            description = decoded
        } else {
            description = HTMLTools.meta("og:description", in: html) ?? ""
        }

        // Creators often link the full written recipe: use it word for word.
        if let linked = await linkedWrittenRecipe(in: description, sourceURL: original.absoluteString, fallbackImage: thumbnail, progress: progress) {
            return linked
        }

        guard APIKeyStore.hasKey else {
            return captionOnly(sourceURL: original.absoluteString, title: title, image: thumbnail, caption: description)
        }

        var evidence = RecipeEvidence(sourceURL: original.absoluteString, kind: "YouTube video")
        evidence.title = title
        evidence.caption = description
        evidence.imageURL = thumbnail
        await progress("Reading the video's captions…")
        evidence.transcript = await youTubeCaptions(in: html)
        if let thumbnail, let thumbURL = URL(string: thumbnail),
           let data = try? await fetchData(thumbURL), let jpeg = VideoAnalyzer.normalisedJPEG(data) {
            evidence.images = [jpeg]
        }
        await progress("Writing up the recipe…")
        return try await ClaudeRecipeWriter.write(evidence)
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

    /// The video's subtitles (the creator's, or YouTube's automatic ones).
    private static func youTubeCaptions(in html: String) async -> String? {
        let tracks = HTMLTools.matches("\"baseUrl\":\"(https://www\\.youtube\\.com/api/timedtext[^\"]*)\".{0,600}?\"languageCode\":\"([a-zA-Z-]+)\"", in: html)
        let options = tracks.compactMap { match -> (url: String, language: String)? in
            guard match.count > 2, let raw = match[1], let language = match[2], let url = decodeJSONString(raw) else { return nil }
            return (url, language)
        }
        guard let track = options.first(where: { $0.language.hasPrefix("en") }) ?? options.first,
              let url = URL(string: track.url),
              let data = try? await fetchData(url),
              let xml = String(data: data, encoding: .utf8) else { return nil }
        let lines = HTMLTools.matches("<(?:text|p)\\b[^>]*>(.*?)</(?:text|p)>", in: xml)
            .compactMap { $0.count > 1 ? $0[1] : nil }
            .map { HTMLTools.clean(HTMLTools.decodeEntities($0)) }
            .filter { !$0.isEmpty }
        return lines.isEmpty ? nil : lines.joined(separator: " ")
    }

    private static func decodeJSONString(_ raw: String) -> String? {
        guard let data = "\"\(raw)\"".data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])) as? String
    }

    // MARK: - Instagram / TikTok / Facebook

    static func importSocialPost(_ url: URL, progress: @escaping ImportProgress) async throws -> ImportedRecipe {
        await progress("Opening the post…")
        let html = try await fetch(url, userAgent: previewUserAgent)
        let image = HTMLTools.meta("og:image", in: html)
        var caption = HTMLTools.meta("og:description", in: html) ?? HTMLTools.meta("description", in: html) ?? ""
        // Instagram format: `123 likes, 4 comments - user on 1 May 2025: "caption"`
        if let range = caption.range(of: ": \"") ?? caption.range(of: ": “") {
            caption = String(caption[range.upperBound...])
            caption = caption.trimmingCharacters(in: CharacterSet(charactersIn: "\"”. ").union(.whitespacesAndNewlines))
        }
        let firstLine = caption.components(separatedBy: "\n").first { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        let title = shortTitle(from: firstLine) ?? HTMLTools.meta("og:title", in: html)

        if let linked = await linkedWrittenRecipe(in: caption, sourceURL: url.absoluteString, fallbackImage: image, progress: progress) {
            return linked
        }

        guard APIKeyStore.hasKey else {
            return captionOnly(sourceURL: url.absoluteString, title: title, image: image, caption: caption)
        }

        let isReel = url.path.contains("/reel") || url.path.contains("/video") || url.path.contains("/tv/")
        var evidence = RecipeEvidence(sourceURL: url.absoluteString, kind: isReel ? "Instagram reel (video)" : "social media post")
        evidence.title = title
        evidence.caption = caption
        evidence.imageURL = image

        let videoLink = HTMLTools.meta("og:video:secure_url", in: html) ?? HTMLTools.meta("og:video", in: html)
        if let videoLink, let videoURL = URL(string: videoLink) {
            evidence.kind = "Instagram reel (video)"
            await progress("Downloading the video…")
            if let file = try? await VideoAnalyzer.download(videoURL) {
                defer { try? FileManager.default.removeItem(at: file) }
                await progress("Looking through the video…")
                evidence.images = await VideoAnalyzer.frames(from: file)
                await progress("Listening to the video…")
                evidence.transcript = await VideoAnalyzer.transcript(from: file)
            }
        }
        if evidence.images.isEmpty, let image, let imageURL = URL(string: image),
           let data = try? await fetchData(imageURL), let jpeg = VideoAnalyzer.normalisedJPEG(data) {
            evidence.images = [jpeg]
        }
        guard evidence.hasContent else { throw RecipeImportError.nothingFound }
        await progress("Writing up the recipe…")
        return try await ClaudeRecipeWriter.write(evidence)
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

    /// If a caption links to a written recipe on a blog, read its recipe card.
    private static func linkedWrittenRecipe(in caption: String, sourceURL: String, fallbackImage: String?, progress: @escaping ImportProgress) async -> ImportedRecipe? {
        let candidates = HTMLTools.links(in: caption).filter { link in
            let host = link.host?.lowercased() ?? ""
            return !socialHosts.contains { host.contains($0) }
        }
        for link in candidates.prefix(3) {
            await progress("Checking the linked recipe…")
            if let html = try? await fetch(link),
               var linked = JSONLDRecipeParser.parse(html: html, sourceURL: sourceURL),
               !linked.ingredients.isEmpty {
                linked.imageURL = linked.imageURL ?? fallbackImage
                linked.notes = "Written recipe: \(link.absoluteString)"
                return linked
            }
        }
        return nil
    }

    /// Best effort without Claude: read the caption only.
    private static func captionOnly(sourceURL: String, title: String?, image: String?, caption: String) -> ImportedRecipe {
        var recipe = ImportedRecipe(sourceURL: sourceURL)
        let parsed = CaptionParser.parse(caption)
        recipe.title = title ?? "Saved recipe"
        recipe.imageURL = image
        recipe.ingredients = parsed.ingredients
        recipe.steps = parsed.steps
        recipe.summary = parsed.intro.prefix(3).joined(separator: "\n").nilIfEmpty
        recipe.warning = ClaudeRecipeError.noKey.errorDescription
        return recipe
    }

    private static func fetchData(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url, timeoutInterval: 30)
        request.setValue(safariUserAgent, forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw RecipeImportError.couldNotDownload
        }
        return data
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
