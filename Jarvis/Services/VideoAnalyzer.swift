import AVFoundation
import Foundation
@preconcurrency import Speech
import UIKit

/// Turns a video into what Claude needs: a transcript of what's said
/// (done on the iPhone itself) and still frames showing on-screen text.
enum VideoAnalyzer {
    // MARK: - Download

    static func download(_ url: URL) async throws -> URL {
        var request = URLRequest(url: url, timeoutInterval: 120)
        request.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", forHTTPHeaderField: "User-Agent")
        let (tempURL, response) = try await URLSession.shared.download(for: request)
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw RecipeImportError.couldNotDownload
        }
        let destination = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
            .appendingPathExtension("mp4")
        try FileManager.default.moveItem(at: tempURL, to: destination)
        return destination
    }

    // MARK: - Frames

    /// Evenly spaced stills, as JPEG. Longer videos get more frames.
    static func frames(from videoURL: URL) async -> [Data] {
        let asset = AVURLAsset(url: videoURL)
        guard let duration = try? await asset.load(.duration).seconds, duration.isFinite, duration > 0 else { return [] }
        let count = min(20, max(6, Int(duration / 5)))
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 1024, height: 1024)
        let tolerance = CMTime(seconds: 0.5, preferredTimescale: 600)
        generator.requestedTimeToleranceBefore = tolerance
        generator.requestedTimeToleranceAfter = tolerance

        var frames: [Data] = []
        for index in 0..<count {
            let seconds = duration * (Double(index) + 0.5) / Double(count)
            let time = CMTime(seconds: seconds, preferredTimescale: 600)
            if let still = try? await generator.image(at: time),
               let jpeg = UIImage(cgImage: still.image).jpegData(compressionQuality: 0.6) {
                frames.append(jpeg)
            }
        }
        return frames
    }

    /// Shrinks any downloaded picture to a JPEG Claude can read.
    static func normalisedJPEG(_ data: Data, maxSide: CGFloat = 1024) -> Data? {
        guard let image = UIImage(data: data) else { return nil }
        let size = image.size
        let scale = min(1, maxSide / max(size.width, size.height))
        let target = CGSize(width: size.width * scale, height: size.height * scale)
        let renderer = UIGraphicsImageRenderer(size: target)
        let resized = renderer.image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
        return resized.jpegData(compressionQuality: 0.7)
    }

    // MARK: - Transcript

    static func speechPermission() async -> Bool {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: return true
        case .denied, .restricted: return false
        default:
            return await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { status in
                    continuation.resume(returning: status == .authorized)
                }
            }
        }
    }

    /// What's said in the video, transcribed on the iPhone. Nil if there's
    /// no speech or transcription isn't allowed.
    static func transcript(from videoURL: URL) async -> String? {
        guard await speechPermission() else { return nil }
        guard let audioURL = await extractAudio(from: videoURL) else { return nil }
        defer { try? FileManager.default.removeItem(at: audioURL) }

        let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-GB")) ?? SFSpeechRecognizer()
        guard let recognizer, recognizer.isAvailable else { return nil }
        let request = SFSpeechURLRecognitionRequest(url: audioURL)
        request.shouldReportPartialResults = false
        request.addsPunctuation = true
        if recognizer.supportsOnDeviceRecognition {
            request.requiresOnDeviceRecognition = true
        }

        let once = OnceFlag()
        return await withCheckedContinuation { continuation in
            let task = recognizer.recognitionTask(with: request) { result, error in
                if let result, result.isFinal {
                    if once.claim() { continuation.resume(returning: result.bestTranscription.formattedString.nilIfEmpty) }
                } else if error != nil {
                    if once.claim() { continuation.resume(returning: nil) }
                }
            }
            // Never wait more than 3 minutes.
            DispatchQueue.global().asyncAfter(deadline: .now() + 180) {
                if once.claim() {
                    task.cancel()
                    continuation.resume(returning: nil)
                }
            }
        }
    }

    private static func extractAudio(from videoURL: URL) async -> URL? {
        let asset = AVURLAsset(url: videoURL)
        guard let tracks = try? await asset.loadTracks(withMediaType: .audio), !tracks.isEmpty else { return nil }
        guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetAppleM4A) else { return nil }
        let output = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
            .appendingPathExtension("m4a")
        export.outputURL = output
        export.outputFileType = .m4a
        await export.export()
        return export.status == .completed ? output : nil
    }
}

/// Makes sure a continuation is resumed exactly once.
private final class OnceFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false

    func claim() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if done { return false }
        done = true
        return true
    }
}
