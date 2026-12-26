import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

/// Los mismos colores que la web: el turquesa de la martineta y la yema.
class Palette extends ThemeExtension<Palette> {
  const Palette({
    required this.shell,
    required this.lift,
    required this.ink,
    required this.soft,
    required this.line,
    required this.teal,
    required this.onTeal,
    required this.yolk,
    required this.alert,
  });

  static const light = Palette(
    shell: Color(0xffeaf1ec),
    lift: Color(0xffffffff),
    ink: Color(0xff12302c),
    soft: Color(0xff4a6660),
    line: Color(0xffcbdad2),
    teal: Color(0xff0d6f64),
    onTeal: Color(0xffffffff),
    yolk: Color(0xffe09a12),
    alert: Color(0xffa3283c),
  );
  static const dark = Palette(
    shell: Color(0xff0f1e1c),
    lift: Color(0xff182b28),
    ink: Color(0xffe4efe9),
    soft: Color(0xff9db8b0),
    line: Color(0xff2a423d),
    teal: Color(0xff7fd0c1),
    onTeal: Color(0xff0f1e1c),
    yolk: Color(0xfff4bd45),
    alert: Color(0xffff9dab),
  );

  final Color shell;
  final Color lift;
  final Color ink;
  final Color soft;
  final Color line;
  final Color teal;
  final Color onTeal;
  final Color yolk;
  final Color alert;

  @override
  Palette copyWith() => this;

  @override
  Palette lerp(Palette? other, double t) => t < 0.5 || other == null ? this : other;
}

extension PaletteOf on BuildContext {
  Palette get palette => Theme.of(this).extension<Palette>()!;
}

/// Las barras de Android, transparentes y con íconos que se lean sobre el fondo.
SystemUiOverlayStyle systemBars(Brightness brightness) {
  final icons = brightness == Brightness.dark ? Brightness.light : Brightness.dark;
  return SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: icons,
    systemNavigationBarColor: Colors.transparent,
    systemNavigationBarIconBrightness: icons,
    systemNavigationBarContrastEnforced: false,
  );
}

ThemeData buildTheme(Brightness brightness) {
  final p = brightness == Brightness.dark ? Palette.dark : Palette.light;
  final base = ThemeData(
    brightness: brightness,
    fontFamily: 'Gabarito',
    colorScheme: ColorScheme(
      brightness: brightness,
      primary: p.teal,
      onPrimary: p.onTeal,
      secondary: p.yolk,
      onSecondary: const Color(0xff12302c),
      error: p.alert,
      onError: p.lift,
      surface: p.shell,
      onSurface: p.ink,
      onSurfaceVariant: p.soft,
      outline: p.soft,
      outlineVariant: p.line,
      surfaceContainerLow: p.lift,
      surfaceContainer: p.lift,
      surfaceContainerHigh: p.lift,
      surfaceContainerHighest: p.line,
      inverseSurface: p.ink,
      onInverseSurface: p.shell,
    ),
    extensions: [p],
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: p.ink, displayColor: p.ink),
    appBarTheme: AppBarTheme(systemOverlayStyle: systemBars(brightness), scrolledUnderElevation: 0),
    sliderTheme: SliderThemeData(
      trackHeight: 6,
      activeTrackColor: p.yolk,
      inactiveTrackColor: p.line,
      thumbColor: p.ink,
      overlayColor: p.yolk.withValues(alpha: 0.2),
      thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 8),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: p.yolk, linearTrackColor: p.line),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(0, 48),
        textStyle: const TextStyle(
          fontFamily: 'Gabarito',
          fontSize: 17,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.lift,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
    ),
    navigationBarTheme: NavigationBarThemeData(
      height: 64,
      elevation: 0,
      backgroundColor: p.lift,
      indicatorColor: Colors.transparent,
      iconTheme: WidgetStateProperty.resolveWith(
        (states) =>
            IconThemeData(size: 25, color: states.contains(WidgetState.selected) ? p.teal : p.soft),
      ),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return TextStyle(
          fontFamily: 'Gabarito',
          fontSize: 13,
          fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
          color: selected ? p.ink : p.soft,
        );
      }),
    ),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
  );
}
