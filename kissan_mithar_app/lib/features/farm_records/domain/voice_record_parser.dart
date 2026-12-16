import 'farm_record_models.dart';

/// What we understood from one spoken sentence.
class ParsedVoice {
  final String text;
  final RecordKind? kind;
  final ExpenseCategory? expense;
  final ActivityType? activity;
  final ProblemType? problem;
  final String? cropId;

  /// Money: total spent (expense) or total received (sale).
  final double? amount;
  final double? quantity;
  final QuantityUnit? unit;
  final double? pricePerUnit;

  /// Labour said as "10 people, 500 each, 2 days".
  final int? workers;
  final int? days;
  final double? wagePerDay;

  /// Bought on credit — "అరువు", "उधार": the money is still owed.
  final bool payLater;

  /// A sale of the whole lot for one price, with no quantity.
  final bool lumpSum;

  /// Advance already received on a sale ("అడ్వాన్స్ 50 వేలు").
  final double? advance;

  const ParsedVoice({
    required this.text,
    this.kind,
    this.expense,
    this.activity,
    this.problem,
    this.cropId,
    this.amount,
    this.quantity,
    this.unit,
    this.pricePerUnit,
    this.workers,
    this.days,
    this.wagePerDay,
    this.payLater = false,
    this.lumpSum = false,
    this.advance,
  });

  bool get understood => kind != null;
}

// ---------------------------------------------------------------------------
// Vocabulary. Matching is by word stem (token startsWith), so suffixes like
// Telugu "-కు", "-లు", Hindi "-ों" do not matter. Lists cover Telugu, Hindi,
// Kannada and English.
// ---------------------------------------------------------------------------

const _sale = ['అమ్మ', 'బేరం', 'बेच', 'बिक', 'बिक्री', 'ಮಾರ', 'sold', 'sell', 'sale'];
const _harvest = [
  'దిగుబడి', 'పండ', 'కోత', 'కోశా', 'కోసా', 'उपज', 'पैदावार', 'कटाई', 'निकल',
  'ಇಳುವರಿ', 'ಕೊಯ್ಲು', 'ಫಸಲು', 'harvest', 'yield', 'produc',
];
const _bought = ['కొన్న', 'కొనా', 'ఖర్చ', 'ఇచ్చా', 'కట్టా', 'खरीद', 'लिया', 'खर्च', 'दिए', 'दिया',
  'ಖರೀದಿ', 'ಖರ್ಚು', 'ಕೊಟ್ಟೆ', 'ಕೊಂಡ', 'bought', 'buy', 'purchas', 'spent', 'paid', 'cost'];

const _labour = ['కూలీ', 'కూలి', 'మనుషుల', 'मजदूर', 'मज़दूर', 'मजूर', 'ಕೂಲಿ', 'ಕಾರ್ಮಿಕ',
  'labour', 'labor', 'worker', 'wage'];
const _machinery = ['ట్రాక్టర', 'ట్రాక్టర్', 'హార్వెస్టర', 'రోటవేటర', 'యంత్ర', 'మిషన', 'ट्रैक्टर',
  'ट्रेक्टर', 'हार्वेस्टर', 'मशीन', 'रोटावेटर', 'ಟ್ರ್ಯಾಕ್ಟರ', 'ಟ್ರಾಕ್ಟರ', 'ಯಂತ್ರ', 'ಹಾರ್ವೆಸ್ಟರ',
  'tractor', 'harvester', 'rotavator', 'machine'];
const _fertilizer = ['యూరియా', 'ఎరువ', 'డీఏపీ', 'డిఏపి', 'పొటాష', 'కాంప్లెక్స', 'यूरिया', 'खाद', 'उर्वरक',
  'डीएपी', 'पोटाश', 'ಯೂರಿಯಾ', 'ಗೊಬ್ಬರ', 'ಡಿಎಪಿ', 'ರಸಗೊಬ್ಬರ', 'urea', 'fertili', 'dap', 'potash',
  'manure', 'compost'];
const _pesticide = ['పురుగుమంద', 'మంద', 'కలుపుమంద', 'कीटनाशक', 'दवा', 'दवाई', 'ಕೀಟನಾಶಕ', 'ಔಷಧ',
  'pesticid', 'insecticid', 'fungicid', 'herbicid', 'medicine'];
const _seeds = ['విత్తనా', 'విత్తనం', 'బీజ', 'बीज', 'ಬೀಜ', 'seed'];
const _transport = ['రవాణా', 'ఆటో', 'లారీ', 'కిరాయి', 'ढुलाई', 'भाड़ा', 'भाडा', 'परिवहन', 'ट्रक',
  'ಸಾಗಣೆ', 'ಲಾರಿ', 'ಬಾಡಿಗೆ', 'transport', 'lorry', 'truck', 'freight'];
const _irrigation = ['నీళ్ల', 'నీళ్లు', 'నీరు', 'నీటి', 'తడి', 'पानी', 'सिंचाई', 'ನೀರ', 'ನೀರಾವರಿ',
  'water', 'irrigat'];
const _spraying = ['పిచికారీ', 'స్ప్రే', 'छिड़क', 'छिडक', 'स्प्रे', 'ಸಿಂಪಡ', 'ಸ್ಪ್ರೇ', 'spray'];
const _sowing = ['విత్తా', 'విత్తడ', 'విత్తు', 'बुवाई', 'बोया', 'बोई', 'ಬಿತ್ತ', 'sow', 'sowed', 'sown'];
const _transplant = ['నాట్ల', 'నాటు', 'నాటా', 'रोपाई', 'रोपा', 'ನಾಟಿ', 'transplant'];
const _weeding = ['కలుపు', 'निराई', 'खरपतवार', 'ಕಳೆ', 'weed'];
const _ploughing = ['దుక్కి', 'దున్న', 'जुताई', 'जोत', 'ಉಳುಮೆ', 'ಉಳು', 'plough', 'plow', 'till'];
const _pruning = ['కత్తిరి', 'छंटाई', 'ಸವರು', 'prun'];

const _pest = ['పురుగ', 'దోమ', 'కీటక', 'कीड़', 'कीड', 'कीट', 'इल्ली', 'ಕೀಟ', 'ಹುಳ', 'pest', 'insect', 'worm'];
const _disease = ['తెగుల', 'రోగ', 'रोग', 'बीमारी', 'ರೋಗ', 'disease', 'blight', 'fungus'];
const _rain = ['వర్ష', 'వాన', 'बारिश', 'बरसात', 'वर्षा', 'ಮಳೆ', 'rain', 'flood'];
const _drought = ['కరువ', 'ఎండిపో', 'सूखा', 'ಬರ', 'drought', 'dry'];
const _hail = ['వడగళ్ల', 'వడగండ్ల', 'ओले', 'ओला', 'ಆಲಿಕಲ್ಲು', 'hail'];
const _wind = ['గాలివాన', 'గాలి', 'तूफान', 'आंधी', 'ಬಿರುಗಾಳಿ', 'ಗಾಳಿ', 'wind', 'storm', 'cyclone'];

const _rate = ['ధర', 'రేటు', 'చొప్పున', 'भाव', 'रेट', 'दाम', 'प्रति', 'ಬೆಲೆ', 'ದರ', 'price', 'rate',
  'per', 'each'];
// "పది మంది", "दस लोग", "ಹತ್ತು ಜನ", "10 workers".
const _people = ['మంది', 'మనుషు', 'కూలీ', 'కూలి', 'లోగ', 'लोग', 'आदमी', 'मजदूर', 'मज़दूर',
  'ಜನ', 'ಕೂಲಿ', 'people', 'worker', 'labour', 'labor', 'men', 'women'];
// "మనిషికి", "ఒక్కొక్కరికి", "हर एक", "ಒಬ್ಬರಿಗೆ", "each".
const _perHead = ['మనిషికి', 'ఒక్కొక్కరి', 'ఒక్కరికి', 'తలకు', 'हर', 'प्रति', 'ಒಬ್ಬರಿಗೆ',
  'ತಲಾ', 'each', 'per'];
const _dayWords = ['రోజు', 'దినా', 'दिन', 'ದಿನ', 'day'];

const _rent = ['కౌలు', 'కౌల', 'लगान', 'ठेका', 'ಗುತ್ತಿಗೆ', 'rent', 'lease'];
const _interest = ['వడ్డీ', 'ब्याज', 'ಬಡ್ಡಿ', 'interest'];

// Bought on credit, to pay later.
const _credit = ['అరువు', 'అరవు', 'ఉద్దెర', 'ఉద్దర', 'उधार', 'उधारी', 'ಉದ್ರಿ', 'ಸಾಲದಲ್ಲಿ',
  'credit', 'udhaar', 'udhar'];
// Advance on a sale.
const _advance = ['అడ్వాన్స', 'అడ్వాన్సు', 'బయానా', 'बयाना', 'एडवांस', 'अग्रिम', 'ಮುಂಗಡ',
  'ಅಡ್ವಾನ್ಸ', 'advance'];

const _rupee = ['రూపాయ', 'రూ', 'रुपय', 'रुपए', 'रुपये', 'रु', 'ರೂಪಾಯ', 'ರೂ', 'rupee', 'rs', '₹'];

const Map<QuantityUnit, List<String>> _units = {
  QuantityUnit.quintal: ['క్వింట', 'క్వింటా', 'क्विंटल', 'कुंटल', 'ಕ್ವಿಂಟ', 'quintal', 'qtl'],
  QuantityUnit.kg: ['కిలో', 'కేజీ', 'किलो', 'केजी', 'ಕಿಲೋ', 'ಕೆಜಿ', 'kg', 'kilo'],
  QuantityUnit.tonne: ['టన్న', 'टन', 'ಟನ್', 'ton'],
  QuantityUnit.bag: ['బస్తా', 'సంచ', 'बोरी', 'बोरा', 'थैल', 'ಚೀಲ', 'bag', 'sack'],
};

const Map<String, List<String>> _crops = {
  'paddy': ['వరి', 'ధాన్య', 'వడ్ల', 'వడ్లు', 'धान', 'चावल', 'ಭತ್ತ', 'paddy', 'rice'],
  'chilli': ['మిర్చి', 'మిరప', 'मिर्च', 'ಮೆಣಸ', 'chilli', 'chili'],
  'cotton': ['పత్తి', 'कपास', 'ಹತ್ತಿ', 'cotton'],
  'maize': ['మొక్కజొన్న', 'मक्का', 'ಮೆಕ್ಕೆಜೋಳ', 'maize', 'corn'],
  'groundnut': ['వేరుశన', 'పల్లీ', 'मूंगफली', 'ಶೇಂಗಾ', 'ಕಡಲೆಕಾಯಿ', 'groundnut', 'peanut'],
  'redgram': ['కంది', 'అరహర', 'अरहर', 'तुअर', 'ತೊಗರಿ', 'redgram', 'tur', 'toor', 'arhar'],
  'tomato': ['టమాట', 'టమోట', 'टमाटर', 'ಟೊಮೆಟೊ', 'ಟೊಮ್ಯಾಟೊ', 'tomato'],
  'onion': ['ఉల్లి', 'प्याज', 'ಈರುಳ್ಳಿ', 'onion'],
  'wheat': ['గోధుమ', 'गेहूं', 'गेहूँ', 'ಗೋಧಿ', 'wheat'],
  'sugarcane': ['చెరకు', 'చెరుకు', 'गन्ना', 'ಕಬ್ಬು', 'sugarcane'],
  'soybean': ['సోయా', 'सोया', 'ಸೋಯಾ', 'soy'],
  // Not "ఆవ" alone: that also starts "ఆవు" (cow).
  'mustard': ['ఆవాల', 'ఆవాలు', 'सरसों', 'सरसो', 'ಸಾಸಿವೆ', 'mustard'],
  // After groundnut, whose Kannada "ಕಡಲೆಕಾಯಿ" also starts with "ಕಡಲೆ".
  'gram': ['శనగ', 'సెనగ', 'चना', 'चने', 'ಕಡಲೆ', 'gram', 'chana', 'chickpea'],
  'mango': ['మామిడి', 'आम', 'ಮಾವು', 'ಮಾವಿನ', 'mango'],
  'banana': ['అరటి', 'केला', 'केले', 'ಬಾಳೆ', 'banana'],
  'coconut': ['కొబ్బరి', 'नारियल', 'ತೆಂಗ', 'coconut'],
  'citrus': ['నిమ్మ', 'బత్తాయి', 'नींबू', 'मौसंबी', 'ನಿಂಬೆ', 'ಮೂಸಂಬಿ', 'lemon', 'citrus', 'lime'],
  'guava': ['జామ', 'अमरूद', 'ಸೀಬೆ', 'ಪೇರಲ', 'guava'],
  'pomegranate': ['దానిమ్మ', 'अनार', 'ದಾಳಿಂಬೆ', 'pomegranate'],
};

// Number words.
const Map<String, double> _small = {
  // Telugu
  'ఒక': 1, 'ఒకటి': 1, 'రెండు': 2, 'మూడు': 3, 'నాలుగు': 4, 'ఐదు': 5, 'అయిదు': 5, 'ఆరు': 6,
  'ఏడు': 7, 'ఎనిమిది': 8, 'తొమ్మిది': 9, 'పది': 10, 'ఇరవై': 20, 'ముప్పై': 30, 'నలభై': 40,
  'యాభై': 50, 'అరవై': 60, 'డెబ్బై': 70, 'ఎనభై': 80, 'తొంభై': 90,
  // Hindi
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'सात': 7,
  'आठ': 8, 'नौ': 9, 'दस': 10, 'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60,
  'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90, 'डेढ़': 1.5, 'ढाई': 2.5,
  // Kannada
  'ಒಂದು': 1, 'ಎರಡು': 2, 'ಮೂರು': 3, 'ನಾಲ್ಕು': 4, 'ಐದು': 5, 'ಆರು': 6, 'ಏಳು': 7, 'ಎಂಟು': 8,
  'ಒಂಬತ್ತು': 9, 'ಹತ್ತು': 10, 'ಇಪ್ಪತ್ತು': 20, 'ಮೂವತ್ತು': 30, 'ನಲವತ್ತು': 40, 'ಐವತ್ತು': 50,
  // English
  'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8,
  'nine': 9, 'ten': 10, 'twenty': 20, 'thirty': 30, 'forty': 40, 'fifty': 50, 'sixty': 60,
  'seventy': 70, 'eighty': 80, 'ninety': 90,
};

// Multiplier stems (matched with startsWith).
const Map<String, double> _multipliers = {
  'వంద': 100, 'వందల': 100, 'సౌ': 100, 'सौ': 100, 'ನೂರ': 100, 'hundred': 100,
  'వేల': 1000, 'వేలు': 1000, 'వెయ్య': 1000, 'हज़ार': 1000, 'हजार': 1000, 'ಸಾವಿರ': 1000,
  'thousand': 1000,
  'లక్ష': 100000, 'लाख': 100000, 'ಲಕ್ಷ': 100000, 'lakh': 100000, 'lac': 100000,
};

bool _hasStem(List<String> tokens, List<String> stems) {
  for (final tok in tokens) {
    for (final s in stems) {
      if (tok.startsWith(s)) return true;
    }
  }
  return false;
}

double? _multiplierOf(String tok) {
  for (final e in _multipliers.entries) {
    if (tok.startsWith(e.key)) return e.value;
  }
  return null;
}

QuantityUnit? _unitOf(String tok) {
  if (tok.isEmpty) return null;
  for (final e in _units.entries) {
    for (final s in e.value) {
      if (tok.startsWith(s)) return e.key;
    }
  }
  return null;
}

class _Num {
  final double value;
  final QuantityUnit? unit;
  final bool isMoney;

  /// Index of the token right after the number.
  final int next;

  /// Index of the token where the number starts.
  final int start;
  const _Num(this.value,
      {this.unit, this.isMoney = false, this.next = 0, this.start = 0});
}

final _leadingNumber = RegExp(r'^(\d+(?:\.\d+)?)(.*)$');

/// Pulls numbers out of the tokens, combining number words
/// ("రెండు వేల ఐదు వందలు" → 2500) and noting a unit if one follows.
List<_Num> _extractNumbers(List<String> tokens) {
  final out = <_Num>[];
  var i = 0;
  while (i < tokens.length) {
    final start = i;
    double total = 0, current = 0;
    var any = false;
    String rest = '';
    while (i < tokens.length) {
      final tok = tokens[i];
      final m = _leadingNumber.firstMatch(tok);
      if (m != null) {
        // A second bare digit group starts a new number.
        if (any && current != 0) break;
        current += double.parse(m.group(1)!);
        rest = m.group(2)!;
        any = true;
        i++;
        final mult = rest.isEmpty ? null : _multiplierOf(rest);
        if (mult != null) {
          if (mult == 100) {
            current *= 100;
          } else {
            total += current * mult;
            current = 0;
          }
          rest = '';
        }
        if (rest.isNotEmpty) break;
        continue;
      }
      final small = _small[tok];
      if (small != null) {
        current += small;
        any = true;
        i++;
        continue;
      }
      final mult = _multiplierOf(tok);
      if (mult != null) {
        if (mult == 100) {
          current = (current == 0 ? 1 : current) * 100;
        } else {
          total += (current == 0 ? 1 : current) * mult;
          current = 0;
        }
        any = true;
        i++;
        continue;
      }
      break;
    }
    if (!any) {
      i++;
      continue;
    }
    final value = total + current;
    // Unit glued to the number ("20క్వింటాళ్లు") or as the next word.
    QuantityUnit? unit = _unitOf(rest);
    var isMoney = rest.isNotEmpty && _rupee.any(rest.startsWith);
    if (unit == null && !isMoney && i < tokens.length) {
      unit = _unitOf(tokens[i]);
      isMoney = _rupee.any((s) => tokens[i].startsWith(s) && tokens[i].length <= s.length + 4);
    }
    if (value > 0) {
      out.add(_Num(value,
          unit: unit, isMoney: isMoney, next: i, start: start));
    }
  }
  return out;
}

List<String> _tokenize(String text) {
  var s = text.toLowerCase();
  // "2,000" / "1,00,000" → plain digits.
  s = s.replaceAllMapped(RegExp(r'(\d),(?=\d)'), (m) => m[1]!);
  s = s.replaceAll('₹', ' ₹ ');
  // Drop full stops that are not decimal points, and other punctuation.
  s = s.replaceAll(RegExp(r'(?<!\d)\.|\.(?!\d)'), ' ');
  s = s.replaceAll(RegExp(r'[,!?।;:"“”()\-/]'), ' ');
  // Two-word crop names said apart.
  s = s.replaceAll(RegExp(r'\b(red|tur|toor)\s+(gram|dal)\b'), 'redgram');
  s = s.replaceAll(RegExp(r'\bbengal\s+gram\b'), 'gram');
  return s.split(RegExp(r'\s+')).where((t) => t.isNotEmpty).toList();
}

/// Turns one spoken sentence into a farm record draft.
///
/// Examples:
///  "యూరియా కొన్నాను"              → expense / fertilizer
///  "కూలీలకు 2,000 ఇచ్చాను"         → expense / labour / ₹2000
///  "ట్రాక్టర్ కు 3,000 ఖర్చయింది"   → expense / machinery / ₹3000
///  "పంటకు నీళ్లు పెట్టాను"           → activity / irrigation
///  "20 క్వింటాళ్ల ధాన్యం అమ్మాను"    → sale / 20 quintal / paddy
ParsedVoice parseFarmSpeech(String text) {
  final tokens = _tokenize(text);
  if (tokens.isEmpty) return ParsedVoice(text: text);

  final nums = _extractNumbers(tokens);
  _Num? qtyNum;
  for (final n in nums) {
    if (n.unit != null) {
      qtyNum = n;
      break;
    }
  }
  // "అడ్వాన్స్ 50 వేలు", "50 हज़ार बयाना": the number right next to an
  // advance word is the advance, not the deal price.
  bool isAdvanceWord(int k) =>
      k >= 0 && k < tokens.length && _advance.any(tokens[k].startsWith);
  // "advance 50,000" wins over "2 lakh, advance …", where the advance word
  // only follows the deal price.
  final advNum = nums
          .where((n) => n.unit == null && isAdvanceWord(n.start - 1))
          .firstOrNull ??
      nums.where((n) => n.unit == null && isAdvanceWord(n.next)).firstOrNull;
  final moneyNums = nums.where((n) => n.unit == null && n != advNum).toList();
  // Prefer a number explicitly marked as rupees.
  moneyNums.sort((a, b) => (b.isMoney ? 1 : 0) - (a.isMoney ? 1 : 0));
  final money = moneyNums.isEmpty ? null : moneyNums.first.value;

  String? cropId;
  for (final e in _crops.entries) {
    if (_hasStem(tokens, e.value)) {
      cropId = e.key;
      break;
    }
  }

  final joined = tokens.join(' ');
  bool has(List<String> stems) => _hasStem(tokens, stems);
  final pesticidePhrase = joined.contains('పురుగు మంద') || has(_pesticide);

  // Labour by head count: "పది మంది కూలీలు, మనిషికి ఐదు వందలు" = 10 × ₹500.
  bool followedBy(_Num n, List<String> stems) =>
      n.next < tokens.length && stems.any(tokens[n.next].startsWith);
  // "మనిషికి 500", "हर एक को 500": the per-head word is up to 3 words back.
  bool precededBy(_Num n, List<String> stems) {
    for (var k = n.start - 1; k >= 0 && k >= n.start - 3; k--) {
      if (stems.any(tokens[k].startsWith)) return true;
    }
    return false;
  }
  final plain = nums.where((n) => n.unit == null && n != advNum).toList();
  final headNum = plain.where((n) => followedBy(n, _people)).firstOrNull;
  final dayNum = plain
      .where((n) => n != headNum && followedBy(n, _dayWords))
      .firstOrNull;
  final rest = plain.where((n) => n != headNum && n != dayNum).toList();
  final perHead = rest.where((n) => precededBy(n, _perHead)).toList()
    ..sort((a, b) => b.value.compareTo(a.value));
  final wageNum = perHead.firstOrNull ??
      (headNum != null && rest.length == 1 ? rest.first : null);

  RecordKind? kind;
  ExpenseCategory? expense;
  ActivityType? activity;
  ProblemType? problem;
  double? amount = money;
  double? price;

  if (has(_sale)) {
    kind = RecordKind.sale;
    if (money != null && qtyNum != null) {
      final looksLikeRate = has(_rate) || money <= 20000;
      if (looksLikeRate) {
        price = money;
        amount = money * qtyNum.value;
      }
    }
  } else if (has(_harvest) && qtyNum != null && money == null) {
    kind = RecordKind.harvest;
  } else if (has(_labour) || (headNum != null && wageNum != null)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.labour;
    if (headNum != null && wageNum != null) {
      amount = headNum.value * wageNum.value * (dayNum?.value ?? 1);
    }
  } else if (has(_interest)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.loanInterest;
  } else if (has(_rent)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.landRent;
  } else if (has(_machinery)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.machinery;
  } else if (has(_fertilizer) && !has(_spraying)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.fertilizer;
  } else if (pesticidePhrase && (has(_bought) || !has(_spraying))) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.pesticide;
  } else if (has(_seeds) && !has(_sowing)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.seeds;
  } else if (has(_transport)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.transport;
  } else if (has(_spraying)) {
    kind = RecordKind.activity;
    activity = ActivityType.spraying;
  } else if (has(_irrigation)) {
    kind = RecordKind.activity;
    activity = ActivityType.irrigation;
  } else if (has(_transplant)) {
    kind = RecordKind.activity;
    activity = ActivityType.transplanting;
  } else if (has(_sowing)) {
    kind = RecordKind.activity;
    activity = ActivityType.sowing;
  } else if (has(_weeding)) {
    kind = RecordKind.activity;
    activity = ActivityType.weeding;
  } else if (has(_ploughing)) {
    kind = money != null ? RecordKind.expense : RecordKind.activity;
    if (kind == RecordKind.expense) {
      expense = ExpenseCategory.landPrep;
    } else {
      activity = ActivityType.landPrep;
    }
  } else if (has(_pruning)) {
    kind = RecordKind.activity;
    activity = ActivityType.pruning;
  } else if (has(_harvest)) {
    // "కోతకు 4000 ఖర్చు" — paying for harvesting.
    if (money != null) {
      kind = RecordKind.expense;
      expense = ExpenseCategory.harvesting;
    } else {
      kind = RecordKind.activity;
      activity = ActivityType.harvesting;
    }
  } else if (has(_hail)) {
    kind = RecordKind.problem;
    problem = ProblemType.hailstorm;
  } else if (has(_rain)) {
    kind = RecordKind.problem;
    problem = ProblemType.heavyRain;
  } else if (has(_drought)) {
    kind = RecordKind.problem;
    problem = ProblemType.drought;
  } else if (has(_disease)) {
    kind = RecordKind.problem;
    problem = ProblemType.disease;
  } else if (has(_pest)) {
    kind = RecordKind.problem;
    problem = ProblemType.pest;
  } else if (has(_wind)) {
    kind = RecordKind.problem;
    problem = ProblemType.strongWind;
  } else if (qtyNum != null && money == null) {
    // "40 క్వింటాళ్లు వచ్చాయి" — a quantity alone is a harvest.
    kind = RecordKind.harvest;
  } else if (money != null || has(_bought)) {
    kind = RecordKind.expense;
    expense = ExpenseCategory.other;
  }

  final isSale = kind == RecordKind.sale;
  return ParsedVoice(
    text: text,
    payLater: kind == RecordKind.expense && has(_credit),
    lumpSum: isSale && qtyNum == null && amount != null,
    advance: isSale ? advNum?.value : null,
    kind: kind,
    expense: expense,
    activity: activity,
    problem: problem,
    cropId: cropId,
    amount: amount,
    quantity: qtyNum?.value,
    unit: qtyNum?.unit,
    pricePerUnit: price,
    workers: expense == ExpenseCategory.labour && headNum != null && wageNum != null
        ? headNum.value.round()
        : null,
    days: expense == ExpenseCategory.labour && headNum != null && wageNum != null
        ? (dayNum?.value ?? 1).round()
        : null,
    wagePerDay: expense == ExpenseCategory.labour && headNum != null
        ? wageNum?.value
        : null,
  );
}
