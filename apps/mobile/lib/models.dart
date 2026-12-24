enum MediaKind { audio, video }

class User {
  const User({required this.id, required this.email, required this.name});

  factory User.fromJson(Map<String, dynamic> json) =>
      User(id: json['id'] as String, email: json['email'] as String, name: json['name'] as String);

  final String id;
  final String email;
  final String name;

  Map<String, dynamic> toJson() => {'id': id, 'email': email, 'name': name};
}

/// Un tema o un video de la biblioteca.
class Media {
  const Media({
    required this.id,
    required this.kind,
    required this.title,
    this.artist,
    this.album,
    this.seconds = 0,
    this.status = 'ready',
    this.progress = 0,
    this.position = 0,
    this.favorite = false,
    this.coverUrl,
  });

  factory Media.fromJson(Map<String, dynamic> json) => Media(
    id: json['id'] as String,
    kind: json['kind'] == 'video' ? MediaKind.video : MediaKind.audio,
    title: json['title'] as String,
    artist: json['artist'] as String?,
    album: json['album'] as String?,
    seconds: (json['duration_seconds'] as num?)?.toDouble() ?? 0,
    status: json['status'] as String,
    progress: (json['progress'] as num?)?.toInt() ?? 0,
    position: (json['position_seconds'] as num?)?.toDouble() ?? 0,
    favorite: json['favorite'] as bool? ?? false,
    coverUrl: json['cover_url'] as String?,
  );

  final String id;
  final MediaKind kind;
  final String title;
  final String? artist;
  final String? album;
  final double seconds;
  final String status;
  final int progress;
  final double position;
  final bool favorite;
  final String? coverUrl;

  bool get isVideo => kind == MediaKind.video;
  bool get isReady => status == 'ready';
  Duration get duration => Duration(milliseconds: (seconds * 1000).round());

  Media copyWith({bool? favorite, double? position}) => Media(
    id: id,
    kind: kind,
    title: title,
    artist: artist,
    album: album,
    seconds: seconds,
    status: status,
    progress: progress,
    position: position ?? this.position,
    favorite: favorite ?? this.favorite,
    coverUrl: coverUrl,
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'kind': kind.name,
    'title': title,
    'artist': artist,
    'album': album,
    'duration_seconds': seconds,
    'status': status,
    'progress': progress,
    'position_seconds': position,
    'favorite': favorite,
    'cover_url': coverUrl,
  };
}

class Playlist {
  const Playlist({required this.id, required this.name, required this.itemIds});

  factory Playlist.fromJson(Map<String, dynamic> json) => Playlist(
    id: json['id'] as String,
    name: json['name'] as String,
    itemIds: (json['item_ids'] as List).cast<String>(),
  );

  final String id;
  final String name;
  final List<String> itemIds;

  Map<String, dynamic> toJson() => {'id': id, 'name': name, 'item_ids': itemIds};
}

/// Qué cargar para reproducir. En un video, `audioUrl` es la versión de solo audio.
class PlaySource {
  const PlaySource({required this.isHls, required this.url, this.audioUrl});

  factory PlaySource.fromJson(Map<String, dynamic> json) => PlaySource(
    isHls: json['type'] == 'hls',
    url: json['url'] as String,
    audioUrl: json['audio_url'] as String?,
  );

  final bool isHls;
  final String url;
  final String? audioUrl;
}
