import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'player.dart';

/// El video en una ventana chica arriba de las otras apps. La parte de Android está en
/// `MainActivity.kt`.
class FloatingVideo {
  FloatingVideo() {
    _channel.setMethodCallHandler((call) async {
      switch (call.method) {
        case 'cambio':
          active.value = call.arguments as bool;
        // La ventana se cerró con la cruz: no tiene que seguir sonando.
        case 'cerrada':
          await _player?.pause();
        case 'auriculares':
          await _player?.pause();
      }
    });
  }

  static const _channel = MethodChannel('app/sistema');

  /// Si ahora se ve solo la ventana chica.
  final active = ValueNotifier(false);
  Player? _player;
  Object? _sent;

  void attach(Player player) {
    detach();
    _player = player..addListener(_update);
  }

  void detach() {
    _player?.removeListener(_update);
    _player = null;
    _send(automatic: false, size: Size.zero);
  }

  Future<void> open() => _channel.invokeMethod('flotar');

  /// Le avisa a Android si, al salir de la app, el video tiene que quedar flotando.
  void _update() {
    final player = _player!;
    _send(automatic: player.showsVideo && player.wanted, size: player.videoSize);
  }

  void _send({required bool automatic, required Size size}) {
    final value = (automatic, size);
    if (value == _sent) return;
    _sent = value;
    _channel.invokeMethod<void>('preparar', {
      'automatico': automatic,
      'ancho': size.width.round(),
      'alto': size.height.round(),
    });
  }
}
