import Nuke
import PochicalDesign
import PochicalKit
import SwiftUI
import UIKit

/// How the chat's photos come (spec/chat.md, Photos), by Nuke, as Signal
/// and Telegram load theirs: fetched once however many lines, quotes and
/// the photo opened large ask at once, read straight at the size they show,
/// kept drawn in memory and as fetched on the disk, each within its limit,
/// the least lately seen let go first. Faces, groups' photo marks and
/// links' page pictures come the same way (PipelinePicture), drawn from
/// memory as soon as a view drawing them is made again.
enum ChatPhotoLoading {
  /// The photos drawn at their size and as fetched, each group's apart
  /// (PhotoCaches), and the blurs their ThumbHashes draw. Nuke's caches and
  /// pipeline are safe from any thread, and read so (followErasing).
  nonisolated static let caches: PhotoCaches = {
    // Among the app's own caches, which the system may empty: all fetched
    // again as they show.
    PhotoCaches(in: cachesFolder.appending(path: "app.pochical.chat-photo-cache"))
  }()

  nonisolated private static var cachesFolder: URL {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
  }

  nonisolated static let pipeline = ImagePipeline(delegate: caches) {
    $0.imageCache = caches.memory
    $0.dataCache = caches.disk
  }

  /// `photo` as a line or a quote shows it: read at most `pixels` on its
  /// longer side, from its small version when it has one (its longer side
  /// past `Chat.photoSmallEdge`, as only such a photo is sent with one, a
  /// sticker never); the photo itself, whole, with no `pixels`. The
  /// member's own photos, held on the device, are read from there and not
  /// kept twice (`whole` held: as it is sent).
  static func request(
    _ photo: LinePhoto, in shelf: PhotoShelf, pixels: Int?, calls: GroupCalls,
    priority: ImageRequest.Priority = .normal, held: Bool = false
  ) -> ImageRequest {
    let small = pixels != nil && max(photo.width, photo.height) > Chat.photoSmallEdge
    var request = ImageRequest(
      id: key(photo.id, in: shelf, small: small),
      data: { try await calls.photo(photo.id, in: shelf, small: small, keep: false) },
      priority: priority,
      options: held ? [.disableDiskCache] : [])
    request.shelf = shelf
    if let pixels {
      request.thumbnail = ImageRequest.ThumbnailOptions(maxPixelSize: CGFloat(pixels))
    }
    return request
  }

  /// A face or a group's photo mark as the app draws it, `size` points at
  /// `scale`, cut to fill: the member's own picked photo, still waiting on
  /// the device for the group to have it, read from there, else one of
  /// `shelf`'s photos; with no shelf, only the one held. `GroupCalls.photo`
  /// keeps it on the disk.
  static func picture(
    _ photoID: String, in shelf: PhotoShelf?, size: CGSize, scale: CGFloat, calls: GroupCalls
  ) -> ImageRequest {
    var request = ImageRequest(
      id: "picture/\(shelf?.key ?? "")/\(photoID)",
      data: {
        if let held = ChatPhotos.held(photoID, in: .mine) { return held }
        guard let shelf else { throw NoPicture() }
        return try await calls.photo(photoID, in: shelf)
      },
      options: [.disableDiskCache])
    request.shelf = shelf
    request.thumbnail = filling(size, scale: scale)
    return request
  }

  /// A link preview's picture, read to fill `size` points at `scale`, whole
  /// for none. `GroupCalls.previewImage` keeps it on the disk.
  static func previewImage(_ imageID: String, size: CGSize?, scale: CGFloat, calls: GroupCalls)
    -> ImageRequest
  {
    var request = ImageRequest(
      id: "preview/\(imageID)", data: { try await calls.previewImage(imageID) },
      options: [.disableDiskCache])
    request.thumbnail = size.map { filling($0, scale: scale) }
    return request
  }

  private static func filling(_ size: CGSize, scale: CGFloat) -> ImageRequest.ThumbnailOptions {
    ImageRequest.ThumbnailOptions(
      size: CGSize(width: size.width * scale, height: size.height * scale), unit: .pixels,
      contentMode: .aspectFill)
  }

  /// A picture with nowhere to read it from.
  private struct NoPicture: Error {}

  /// What a photo is kept under, small or whole.
  nonisolated private static func key(_ photoID: String, in shelf: PhotoShelf, small: Bool)
    -> String
  {
    "\(shelf.key)/\(photoID)\(small ? "?size=small" : "")"
  }

  /// `photo` as a line shows it in its box at `scale`.
  static func lineRequest(
    _ photo: LinePhoto, in shelf: PhotoShelf, scale: CGFloat, calls: GroupCalls,
    held: Bool = false
  ) -> ImageRequest? {
    pixels(of: photo, shown: PhotoBox.size(of: photo), scale: scale).map {
      request(photo, in: shelf, pixels: $0, calls: calls, held: held)
    }
  }

  /// Lets go of the photos the device lets go of (`ChatPhotos.forget`,
  /// `ChatPhotos.eraseAll`, `groupLeft`): a line taken back, every photo
  /// with the account, a group's with the group. What memory holds of one
  /// taken back goes as it is let go, its line no longer drawn.
  static func followErasing() {
    // Where 1.4.0 and before kept the photos fetched, under names no group
    // could be told by (#1174): let go of in the background, as the app
    // starts.
    DispatchQueue.global(qos: .utility).async {
      try? FileManager.default.removeItem(
        at: cachesFolder.appending(path: "app.pochical.chat-photos"))
    }
    let center = NotificationCenter.default
    center.addObserver(forName: ChatPhotos.forgotten, object: nil, queue: nil) { note in
      guard let photoID = note.userInfo?["photoID"] as? String,
        let shelf = note.userInfo?["shelf"] as? PhotoShelf
      else { return }
      for small in [true, false] {
        caches.disk?.removeData(for: key(photoID, in: shelf, small: small))
      }
    }
    center.addObserver(forName: ChatPhotos.erased, object: nil, queue: nil) { _ in
      caches.removeAll()
    }
    // A group the device held, left or ended, takes its photos and faces
    // with it, the other groups' staying (`groupLeft` is told of no other,
    // so never as a device takes its values again), in the background, as
    // it is told from within the sync.
    center.addObserver(forName: groupLeft, object: nil, queue: nil) { note in
      guard let groupID = note.userInfo?["groupID"] as? String else { return }
      Task(priority: .utility) { await caches.forget(.group(groupID)) }
    }
  }

  /// The longer side, in pixels, `photo` is read at to fill `shown`.
  static func pixels(of photo: LinePhoto, shown: CGSize, scale: CGFloat) -> Int? {
    guard photo.width > 0, photo.height > 0 else { return nil }
    let width = CGFloat(photo.width)
    let height = CGFloat(photo.height)
    let scale = min(max(shown.width / width, shown.height / height) * scale, 1)
    return Int((max(width, height) * scale).rounded(.up))
  }

  /// What the chat drew of `photo` and holds still, shown at once as it
  /// opens large while the photo itself comes: the line's, else its blur.
  static func held(_ photo: LinePhoto, in shelf: PhotoShelf, scale: CGFloat, calls: GroupCalls)
    -> UIImage?
  {
    let drawn = lineRequest(photo, in: shelf, scale: scale, calls: calls).flatMap {
      pipeline.cache[$0]?.image
    }
    return drawn ?? blur(of: photo, in: shelf)
  }

  /// The blur `photo`'s ThumbHash draws, kept beside the photos, `shelf`'s.
  static func blur(of photo: LinePhoto, in shelf: PhotoShelf) -> UIImage? {
    guard let hash = photo.thumbHash else { return nil }
    let memory = caches.images(of: shelf)
    let key = ImageCacheKey(key: "blur/\(shelf.key)/\(photo.id)")
    if let kept = memory[key] {
      return kept.image
    }
    guard let drawn = ThumbHash.image(hash) else { return nil }
    let image = UIImage(cgImage: drawn)
    memory[key] = ImageContainer(image: image)
    return image
  }

  /// The photo itself, as fetched: to save or share.
  static func whole(_ photo: LinePhoto, in shelf: PhotoShelf, calls: GroupCalls) async -> Data? {
    let held = ChatPhotos.heldFile(photo.id, in: shelf) != nil
    return try? await pipeline.data(
      for: request(photo, in: shelf, pixels: nil, calls: calls, held: held)
    ).0
  }
}

/// A small picture the app reads by `ChatPhotoLoading.pipeline`, filling its
/// frame, `placeholder` until it comes: drawn from memory in its first
/// frame when memory holds it, as a face or a page's picture drawn anew
/// (its line's cell made again) would otherwise blink to its placeholder.
struct PipelinePicture<Placeholder: View>: View {
  let request: ImageRequest?
  @ViewBuilder let placeholder: Placeholder
  /// The picture as it came, while memory may have let it go.
  @State private var loaded: (key: ImageCacheKey, image: UIImage)?

  var body: some View {
    let key = request.map { ImageCacheKey(request: $0) }
    let held = request.flatMap { ChatPhotoLoading.pipeline.cache[$0]?.image }
    let image = held ?? loaded.flatMap { $0.key == key ? $0.image : nil }
    Group {
      if let image {
        Image(uiImage: image).resizable().scaledToFill()
      } else {
        placeholder
      }
    }
    .task(id: key) {
      guard held == nil, let request, let key,
        let image = try? await ChatPhotoLoading.pipeline.image(for: request)
      else { return }
      loaded = (key, image)
    }
  }
}

/// The box a photo fits in, and how far from square it may be before its
/// ends are cut, as LINE crops a panorama in the chat (/design's
/// photoSize).
enum PhotoBox {
  static let width: CGFloat = 220
  static let height: CGFloat = 260
  static let widest: CGFloat = 2
  static let tallest: CGFloat = 0.5

  /// The size a photo takes in the chat.
  static func size(of photo: LinePhoto) -> CGSize {
    let aspect = min(
      max(CGFloat(photo.width) / CGFloat(max(photo.height, 1)), tallest), widest)
    let width = min(Self.width, Self.height * aspect)
    return CGSize(width: width, height: width / aspect)
  }
}

/// Fetches ahead the photos of the lines near those in sight
/// (`Chat.photoPrefetchScreens`), drawn as their lines will draw them, and
/// lets go of those scrolled away, as Signal and Telegram fetch ahead what
/// is about to come into sight.
@MainActor final class PhotoPrefetch {
  private let prefetcher = ImagePrefetcher(pipeline: ChatPhotoLoading.pipeline)
  private var near: [String: ImageRequest] = [:]

  /// The photos and stickers near those in sight, on `shelf`, are now
  /// `photos` and `stickers`: each fetched as its line draws it.
  func near(
    _ photos: [LinePhoto], stickers: [LineSticker] = [], in shelf: PhotoShelf, scale: CGFloat,
    calls: GroupCalls
  ) {
    var requests: [String: ImageRequest] = [:]
    for photo in photos {
      requests[photo.id] = ChatPhotoLoading.lineRequest(
        photo, in: shelf, scale: scale, calls: calls,
        held: ChatPhotos.heldFile(photo.id, in: shelf) != nil)
    }
    // Whole, as a moving sticker is read (StickerLook.moving).
    for sticker in stickers {
      requests[sticker.id] = ChatPhotoLoading.request(
        sticker.photo, in: shelf, pixels: nil, calls: calls,
        held: ChatPhotos.heldFile(sticker.id, in: shelf) != nil)
    }
    near(requests)
  }

  /// The photos about to be swiped to opened large, on `shelf`,
  /// are now `photos`: each fetched whole, as it opens.
  func whole(_ photos: [LinePhoto], in shelf: PhotoShelf, calls: GroupCalls) {
    var requests: [String: ImageRequest] = [:]
    for photo in photos {
      requests[photo.id] = ChatPhotoLoading.request(
        photo, in: shelf, pixels: nil, calls: calls,
        held: ChatPhotos.heldFile(photo.id, in: shelf) != nil)
    }
    near(requests)
  }

  private func near(_ requests: [String: ImageRequest]) {
    let gone = near.filter { requests[$0.key] == nil }.map(\.value)
    let new = requests.filter { near[$0.key] == nil }.map(\.value)
    near = requests
    if !gone.isEmpty { prefetcher.stopPrefetching(with: gone) }
    if !new.isEmpty { prefetcher.startPrefetching(with: new) }
  }

  func stop() {
    near = [:]
    prefetcher.stopPrefetching()
  }
}
