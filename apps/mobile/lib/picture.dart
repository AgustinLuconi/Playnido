import 'package:flutter/services.dart';

const _channel = MethodChannel('app/sistema');

/// Abre las fotos del teléfono y devuelve la elegida, ya achicada y en JPEG, o null si se
/// arrepintió. La parte de Android está en `MainActivity.kt`.
///
/// Tira una [PlatformException] si la imagen no se puede leer.
Future<Uint8List?> pickPicture() => _channel.invokeMethod<Uint8List>('elegirImagen');
