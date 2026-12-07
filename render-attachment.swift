import AppKit
import Foundation
import ImageIO
import PDFKit

enum Failure: Error {
    case invalidImage, invalidPDF, lockedPDF, pageLimit, render
}

func saveJPEG(_ bitmap: NSBitmapImageRep, at url: URL) throws {
    guard let data = bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.86]) else {
        throw Failure.render
    }
    try data.write(to: url)
}

func render() throws {
    let arguments = CommandLine.arguments
    let input = URL(fileURLWithPath: arguments[1])
    let output = URL(fileURLWithPath: arguments[2], isDirectory: true)
    if arguments[3] == "pdf" {
        guard let document = PDFDocument(url: input) else {
            throw Failure.invalidPDF
        }
        if document.isLocked { throw Failure.lockedPDF }
        if document.pageCount == 0 { throw Failure.invalidPDF }
        if document.pageCount > (Int(arguments[4]) ?? 8) { throw Failure.pageLimit }
        var extracted = ""
        for index in 0..<document.pageCount {
            guard let page = document.page(at: index) else { throw Failure.render }
            let bounds = page.bounds(for: .cropBox)
            let rotation = page.rotation % 180 != 0
            let naturalWidth = rotation ? bounds.height : bounds.width
            let naturalHeight = rotation ? bounds.width : bounds.height
            guard naturalWidth > 0, naturalHeight > 0, naturalWidth.isFinite, naturalHeight.isFinite else {
                throw Failure.render
            }
            let scale = 1600 / max(naturalWidth, naturalHeight)
            let size = CGSize(width: max(1, (naturalWidth * scale).rounded()),
                              height: max(1, (naturalHeight * scale).rounded()))
            let image = page.thumbnail(of: size, for: .cropBox)
            guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff) else {
                throw Failure.render
            }
            try saveJPEG(bitmap, at: output.appendingPathComponent("\(index + 1).jpg"))
            if let text = page.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty,
               extracted.count < 12000 {
                extracted += "\(index + 1)ページ目\n" + String(text.prefix(12000 - extracted.count)) + "\n"
            }
        }
        let metadata: [String: Any] = ["pages": document.pageCount, "text": extracted]
        let payload = try JSONSerialization.data(withJSONObject: metadata)
        FileHandle.standardOutput.write(payload)
    } else {
        guard let source = CGImageSourceCreateWithURL(input as CFURL, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Double,
              let height = properties[kCGImagePropertyPixelHeight] as? Double,
              width > 0, height > 0, width * height <= 60_000_000,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                  kCGImageSourceCreateThumbnailFromImageAlways: true,
                  kCGImageSourceCreateThumbnailWithTransform: true,
                  kCGImageSourceThumbnailMaxPixelSize: 1600,
              ] as CFDictionary) else { throw Failure.invalidImage }
        try saveJPEG(NSBitmapImageRep(cgImage: image), at: output.appendingPathComponent("1.jpg"))
        print("{\"pages\":1}")
    }
}
do {
    try render()
} catch {
    let message: String
    switch error {
    case Failure.invalidImage: message = "画像が破損しているか、6,000万画素を超えています。"
    case Failure.invalidPDF: message = "PDF を開けませんでした。"
    case Failure.lockedPDF: message = "PDF のパスワード保護を解除してから添付してください。"
    case Failure.pageLimit: message = "PDF は1ファイル8ページまでです。分割して添付してください。"
    default: message = "添付ファイルのプレビューを生成できませんでした。"
    }
    FileHandle.standardError.write(Data(message.utf8))
    exit(1)
}
