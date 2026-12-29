enum MediaKind { audio, video }

class User {
  const User({required this.id, required this.email, required this.name, this.handle});

  factory User.fromJson(Map<String, dynamic> json) => User(
    id: json['id'] as String,
    email: json['email'] as String,
    name: json['name'] as String,
    handle: json['handle'] as String?,
  );

  final String id;
  final String email;
  final String name;

  /// El nombre de su canal, si ya lo creó.
  final String? handle;

  bool sameAs(User other) =>
      id == other.id && email == other.email && name == other.name && handle == other.handle;

  Map<String, dynamic> toJson() => {'id': id, 'email': email, 'name': name, 'handle': handle};
}

/// El canal de quien publicó algo.
class Channel {
  const Channel({
    required this.handle,
    required this.name,
    this.bio,
    this.followers = 0,
    this.following = false,
    this.mine = false,
  });

  factory Channel.fromJson(Map<String, dynamic> json) => Channel(
    handle: json['handle'] as String,
    name: json['name'] as String,
    bio: json['bio'] as String?,
    followers: (json['followers'] as num?)?.toInt() ?? 0,
    following: json['following'] as bool? ?? false,
    mine: json['mine'] as bool? ?? false,
  );

  final String handle;
  final String name;
  final String? bio;
  final int followers;
  final bool following;
  final bool mine;

  Map<String, dynamic> toJson() => {'handle': handle, 'name': name};
}

/// Un tema o un video, propio o publicado por otra persona.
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
    this.mine = true,
    this.channel,
    this.description,
    this.license,
    this.licenseAuthor,
    this.licenseUrl,
    this.hasLyrics = false,
    this.hasRhythm = false,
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
    mine: json['mine'] as bool? ?? true,
    channel: json['channel'] == null
        ? null
        : Channel.fromJson(json['channel'] as Map<String, dynamic>),
    description: json['description'] as String?,
    license: json['license'] as String?,
    licenseAuthor: json['license_author'] as String?,
    licenseUrl: json['license_source_url'] as String?,
    hasLyrics: json['has_lyrics'] as bool? ?? false,
    hasRhythm: json['has_rhythm'] as bool? ?? false,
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

  /// Si lo subió esta cuenta.
  final bool mine;
  final Channel? channel;
  final String? description;
  final String? license;
  final String? licenseAuthor;

  /// La página de donde salió, si es de licencia libre.
  final String? licenseUrl;
  final bool hasLyrics;
  final bool hasRhythm;

  bool get isVideo => kind == MediaKind.video;
  bool get isReady => status == 'ready';

  /// Si es un video que todavía nadie empezó a convertir. La música no informa su avance.
  bool get isWaiting => status == 'processing' && isVideo && progress == 0;
  Duration get duration => Duration(milliseconds: (seconds * 1000).round());

  /// Como se va a ver si se le saca la imagen.
  Media withoutCover() => Media.fromJson({...toJson(), 'cover_url': null});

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
    mine: mine,
    channel: channel,
    description: description,
    license: license,
    licenseAuthor: licenseAuthor,
    licenseUrl: licenseUrl,
    hasLyrics: hasLyrics,
    hasRhythm: hasRhythm,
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
    'mine': mine,
    'channel': channel?.toJson(),
    'description': description,
    'license': license,
    'license_author': licenseAuthor,
    'license_source_url': licenseUrl,
    'has_lyrics': hasLyrics,
    'has_rhythm': hasRhythm,
  };
}

/// Una parte de lo publicado. Con [next] se pide lo que sigue.
typedef MediaPage = ({List<Media> items, String? next});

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
