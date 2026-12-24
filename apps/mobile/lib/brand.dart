/// El nombre de la app vive acá. En Android también está en `res/values/strings.xml`.
const brand = 'Playnido';

/// Servidor que viene cargado en el ingreso. Se define al compilar:
/// `flutter build apk --dart-define=SERVER_URL=https://...`
const defaultServer = String.fromEnvironment('SERVER_URL');
