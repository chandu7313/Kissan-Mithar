import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';

Widget localImage(String path, double size) => Image.file(
      File(path),
      width: size,
      height: size,
      fit: BoxFit.cover,
      errorBuilder: (_, _, _) => const Icon(Icons.receipt_long),
    );

/// Copies a picked photo out of the temporary cache into the app's own
/// documents folder so it is not cleaned up by the OS.
Future<String> keepPhoto(String pickedPath) async {
  try {
    final dir = await getApplicationDocumentsDirectory();
    final target = Directory('${dir.path}/farm_records');
    if (!await target.exists()) await target.create(recursive: true);
    final name = 'bill_${DateTime.now().millisecondsSinceEpoch}.jpg';
    final copy = await File(pickedPath).copy('${target.path}/$name');
    return copy.path;
  } catch (_) {
    return pickedPath;
  }
}
