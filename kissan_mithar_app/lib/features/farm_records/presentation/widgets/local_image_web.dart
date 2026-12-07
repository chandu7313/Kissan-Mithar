import 'package:flutter/material.dart';

Widget localImage(String path, double size) => Image.network(
      path,
      width: size,
      height: size,
      fit: BoxFit.cover,
      errorBuilder: (_, _, _) => const Icon(Icons.receipt_long),
    );

/// On web the picked file is a blob URL; keep it as is.
Future<String> keepPhoto(String pickedPath) async => pickedPath;
