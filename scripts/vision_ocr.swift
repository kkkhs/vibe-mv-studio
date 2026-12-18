import Foundation
import ImageIO
import Vision

struct ManifestEntry: Decodable {
  let file: String
  let sec: Double
}

struct OcrLine: Encodable {
  let text: String
  let confidence: Double
  let y: Double
}

struct FrameOCR: Encodable {
  let file: String
  let sec: Double
  let lines: [OcrLine]
}

guard CommandLine.arguments.count >= 6 else {
  fputs("Usage: vision_ocr <manifest_json> <out_json> <crop_top> <crop_bottom> <langs_csv>\n", stderr)
  exit(1)
}

let manifestUrl = URL(fileURLWithPath: CommandLine.arguments[1])
let outUrl = URL(fileURLWithPath: CommandLine.arguments[2])
let cropTop = max(0.0, min(0.95, Double(CommandLine.arguments[3]) ?? 0.78))
let cropBottom = max(cropTop + 0.02, min(1.0, Double(CommandLine.arguments[4]) ?? 1.0))
let langs = CommandLine.arguments[5]
  .split(separator: ",")
  .map { String($0).trimmingCharacters(in: .whitespacesAndNewlines) }
  .filter { !$0.isEmpty }

let manifestData = try Data(contentsOf: manifestUrl)
let entries = try JSONDecoder().decode([ManifestEntry].self, from: manifestData)

var results: [FrameOCR] = []
results.reserveCapacity(entries.count)

for entry in entries {
  let fileUrl = URL(fileURLWithPath: entry.file)
  guard let src = CGImageSourceCreateWithURL(fileUrl as CFURL, nil),
        let fullImage = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
    results.append(FrameOCR(file: fileUrl.lastPathComponent, sec: entry.sec, lines: []))
    continue
  }

  let w = Double(fullImage.width)
  let h = Double(fullImage.height)
  let cropRect = CGRect(
    x: 0,
    y: floor(cropTop * h),
    width: w,
    height: max(16.0, ceil((cropBottom - cropTop) * h))
  )
  let targetImage = fullImage.cropping(to: cropRect) ?? fullImage

  var recognized: [OcrLine] = []
  let request = VNRecognizeTextRequest { req, err in
    if let err = err {
      fputs("OCR error on \(fileUrl.lastPathComponent): \(err)\n", stderr)
      return
    }
    guard let obs = req.results as? [VNRecognizedTextObservation] else { return }
    // Vision origin is bottom-left; higher y means higher on the frame.
    let sorted = obs.sorted { $0.boundingBox.origin.y > $1.boundingBox.origin.y }
    for item in sorted {
      guard let top = item.topCandidates(1).first else { continue }
      let text = top.string.trimmingCharacters(in: .whitespacesAndNewlines)
      if text.isEmpty { continue }
      let yTopDown = 1.0 - Double(item.boundingBox.origin.y + item.boundingBox.size.height * 0.5)
      recognized.append(OcrLine(
        text: text,
        confidence: ((Double(top.confidence) * 1000.0).rounded() / 1000.0),
        y: ((yTopDown * 1000.0).rounded() / 1000.0)
      ))
    }
  }
  request.recognitionLevel = .accurate
  request.recognitionLanguages = langs.isEmpty ? ["zh-Hans", "en-US"] : langs
  request.usesLanguageCorrection = true

  let handler = VNImageRequestHandler(cgImage: targetImage, options: [:])
  try handler.perform([request])
  results.append(FrameOCR(file: fileUrl.lastPathComponent, sec: entry.sec, lines: recognized))
}

let encoder = JSONEncoder()
encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
let outData = try encoder.encode(results)
try outData.write(to: outUrl)
