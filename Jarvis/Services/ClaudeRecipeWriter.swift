import Foundation

/// Everything Jarvis gathered about a recipe, for Claude to read.
struct RecipeEvidence: Sendable {
    var sourceURL: String
    /// e.g. "Instagram reel", "YouTube video", "recipe website", "video"
    var kind: String
    var title: String?
    var caption: String?
    var transcript: String?
    var pageText: String?
    /// JPEG stills from the video, or pictures from the post.
    var images: [Data] = []
    var imageURL: String?

    var hasContent: Bool {
        !(caption ?? "").isEmpty || !(transcript ?? "").isEmpty || !(pageText ?? "").isEmpty || !images.isEmpty
    }
}

enum ClaudeRecipeError: LocalizedError {
    case noKey
    case badKey
    case notARecipe
    case declined
    case failed(String)

    var errorDescription: String? {
        switch self {
        case .noKey: return "Add your Claude key in Jarvis settings (the gear on the Recipes tab) so Jarvis can read videos for you."
        case .badKey: return "Claude didn't accept the key. Check it in Jarvis settings."
        case .notARecipe: return "This doesn't seem to contain a recipe."
        case .declined: return "Claude couldn't help with this one."
        case .failed(let message): return "Claude couldn't write this recipe: \(message)"
        }
    }
}

/// Asks Claude to turn transcripts, captions, video frames and web pages
/// into one clean, accurate recipe.
enum ClaudeRecipeWriter {
    static let model = "claude-opus-5-5"
    private static let endpoint = URL(string: "https://api.anthropic.com/v1/messages")!

    private static let systemPrompt = """
    You turn cooking content into a clean, accurate written recipe for a home cook in the UK.

    You may be given any of: a transcript of the video's speech (automatic speech-to-text, so it can mishear words), still frames from the video in order (on-screen text often lists ingredients and amounts), the post caption or video description, and the text of a web page.

    Accuracy matters more than anything else. The cook will shop and cook from what you write.
    - Use only what the sources say or show. Never invent ingredients, amounts, temperatures or times.
    - Cross-check the sources. For amounts and spellings, trust on-screen text and written captions over the speech transcript. Fix obvious speech-to-text mistakes from context (for example "time" meaning "thyme").
    - Include every ingredient the method uses, including small ones mentioned in passing such as oil, salt or water.
    - Keep the creator's amounts and units exactly. Do not convert or round.
    - If an amount is never given, write the ingredient without an amount and mention it in "uncertain".
    - If two sources disagree, use the most reliable one and mention the conflict in "uncertain".

    Format:
    - title: the dish's name, not a clickbait video title.
    - summary: one short sentence describing the dish.
    - servings and total_time: as stated by the creator, otherwise an empty string.
    - ingredients: one per entry, amount first, e.g. "200g spaghetti" or "2 garlic cloves, finely chopped". Only if the recipe has separate parts, add a heading entry ending in a colon, e.g. "For the sauce:".
    - steps: clear steps in order, one per entry, without numbers. Keep stated temperatures (with fan/gas equivalents if given) and times.
    - notes: tips the creator gives, or an empty string.
    - uncertain: short notes on anything missing, unclear or conflicting. Empty if none.
    - is_recipe: false if the content is not a recipe.
    """

    private static let schema: [String: Any] = [
        "type": "object",
        "properties": [
            "is_recipe": ["type": "boolean"],
            "title": ["type": "string"],
            "summary": ["type": "string"],
            "servings": ["type": "string"],
            "total_time": ["type": "string"],
            "ingredients": ["type": "array", "items": ["type": "string"]],
            "steps": ["type": "array", "items": ["type": "string"]],
            "notes": ["type": "string"],
            "uncertain": ["type": "array", "items": ["type": "string"]],
        ],
        "required": ["is_recipe", "title", "summary", "servings", "total_time", "ingredients", "steps", "notes", "uncertain"],
        "additionalProperties": false,
    ]

    private struct Output: Decodable {
        let is_recipe: Bool
        let title: String
        let summary: String
        let servings: String
        let total_time: String
        let ingredients: [String]
        let steps: [String]
        let notes: String
        let uncertain: [String]
    }

    static func write(_ evidence: RecipeEvidence) async throws -> ImportedRecipe {
        guard let key = APIKeyStore.key else { throw ClaudeRecipeError.noKey }

        var content: [[String: Any]] = []
        for (index, jpeg) in evidence.images.prefix(20).enumerated() {
            content.append(["type": "text", "text": "Image \(index + 1) of \(min(evidence.images.count, 20)):"])
            content.append([
                "type": "image",
                "source": ["type": "base64", "media_type": "image/jpeg", "data": jpeg.base64EncodedString()],
            ])
        }
        content.append(["type": "text", "text": describe(evidence)])

        var body: [String: Any] = [
            "model": model,
            "max_tokens": 16000,
            "system": systemPrompt,
            "messages": [["role": "user", "content": content]],
            "output_config": [
                "effort": "high",
                "format": ["type": "json_schema", "schema": schema],
            ],
            // If Claude Opus declines, the API retries on another model.
            "fallbacks": "default",
        ]

        var (status, json) = try await send(body, key: key, beta: "server-side-fallback-2026-07-01")
        if status == 400 {
            // Retry once without the optional fallback feature.
            body.removeValue(forKey: "fallbacks")
            (status, json) = try await send(body, key: key, beta: nil)
        }
        if status == 401 || status == 403 { throw ClaudeRecipeError.badKey }
        guard status == 200 else {
            let message = ((json["error"] as? [String: Any])?["message"] as? String) ?? "error \(status)"
            throw ClaudeRecipeError.failed(message)
        }

        let stopReason = json["stop_reason"] as? String
        if stopReason == "refusal" { throw ClaudeRecipeError.declined }
        let blocks = json["content"] as? [[String: Any]] ?? []
        guard let text = blocks.last(where: { $0["type"] as? String == "text" })?["text"] as? String,
              let data = text.data(using: .utf8) else {
            throw ClaudeRecipeError.failed("the reply was empty (\(stopReason ?? "unknown")).")
        }
        let output: Output
        do {
            output = try JSONDecoder().decode(Output.self, from: data)
        } catch {
            throw ClaudeRecipeError.failed("the reply couldn't be read.")
        }
        guard output.is_recipe, !output.ingredients.isEmpty || !output.steps.isEmpty else {
            throw ClaudeRecipeError.notARecipe
        }

        var recipe = ImportedRecipe(sourceURL: evidence.sourceURL)
        recipe.title = output.title.nilIfEmpty ?? evidence.title ?? "Recipe"
        recipe.summary = output.summary.nilIfEmpty
        recipe.servings = output.servings.nilIfEmpty
        recipe.totalTime = output.total_time.nilIfEmpty
        recipe.ingredients = output.ingredients.compactMap { $0.nilIfEmpty }
        recipe.steps = output.steps.compactMap { $0.nilIfEmpty }
        recipe.notes = output.notes.nilIfEmpty
        recipe.imageURL = evidence.imageURL
        let uncertain = output.uncertain.compactMap { $0.nilIfEmpty }
        if !uncertain.isEmpty {
            recipe.warning = "Worth checking: " + uncertain.joined(separator: " ")
        }
        return recipe
    }

    private static func describe(_ evidence: RecipeEvidence) -> String {
        var parts = ["Source: \(evidence.kind) at \(evidence.sourceURL)"]
        if !evidence.images.isEmpty {
            parts.append("The images above are \(evidence.kind.contains("video") || evidence.kind.contains("reel") ? "stills from the video, in order" : "pictures from the post").")
        }
        if let title = evidence.title?.nilIfEmpty {
            parts.append("Title:\n\(title)")
        }
        if let caption = evidence.caption?.nilIfEmpty {
            parts.append("Caption / description:\n\(caption)")
        }
        if let transcript = evidence.transcript?.nilIfEmpty {
            parts.append("Speech transcript (automatic, may contain mistakes):\n\(transcript)")
        } else if evidence.kind.contains("video") || evidence.kind.contains("reel") {
            parts.append("No speech transcript was available.")
        }
        if let page = evidence.pageText?.nilIfEmpty {
            parts.append("Web page text:\n\(page)")
        }
        parts.append("Write the recipe.")
        return parts.joined(separator: "\n\n")
    }

    private static func send(_ body: [String: Any], key: String, beta: String?) async throws -> (Int, [String: Any]) {
        var request = URLRequest(url: endpoint, timeoutInterval: 300)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(key, forHTTPHeaderField: "x-api-key")
        request.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        if let beta { request.setValue(beta, forHTTPHeaderField: "anthropic-beta") }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw ClaudeRecipeError.failed("no internet connection, or it took too long.")
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        return (status, json)
    }
}
