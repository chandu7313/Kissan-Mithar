import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../core/localization/app_language.dart';
import '../domain/farm_record_models.dart';

/// Short, simple words for the Farm Records service in the four app
/// languages. Kept deliberately brief: the screens lean on pictures, and every
/// prompt can also be heard aloud.
///
/// Each entry is [English, Telugu, Hindi, Kannada].
const Map<String, List<String>> _t = {
  // --- Service ---
  'title': ['Farm Records', 'పొలం లెక్కలు', 'खेत का हिसाब', 'ಹೊಲದ ಲೆಕ್ಕ'],
  'tagline': [
    'Every Farm. Every Activity. Every Rupee.',
    'ప్రతి పొలం. ప్రతి పని. ప్రతి రూపాయి.',
    'हर खेत. हर काम. हर रुपया.',
    'ಪ್ರತಿ ಹೊಲ. ಪ್ರತಿ ಕೆಲಸ. ಪ್ರತಿ ರೂಪಾಯಿ.',
  ],
  'slogan': [
    'You speak. We record your farm accounts.',
    'మీరు మాట్లాడండి. మీ పొలం లెక్కలు మేము నమోదు చేస్తాం.',
    'आप बोलिए. आपके खेत का हिसाब हम लिखेंगे.',
    'ನೀವು ಮಾತನಾಡಿ. ನಿಮ್ಮ ಹೊಲದ ಲೆಕ್ಕ ನಾವು ಬರೆಯುತ್ತೇವೆ.',
  ],

  // --- Main menu ---
  'speakRecord': ['Speak & Record', 'మాట్లాడి నమోదు', 'बोलकर लिखें', 'ಮಾತನಾಡಿ ದಾಖಲಿಸಿ'],
  'myFarm': ['My Farm', 'నా పొలం', 'मेरा खेत', 'ನನ್ನ ಹೊಲ'],
  'expense': ['Expense', 'ఖర్చు', 'खर्च', 'ಖರ್ಚು'],
  'activity': ['Work', 'పనులు', 'काम', 'ಕೆಲಸ'],
  'harvest': ['Harvest', 'దిగుబడి', 'उपज', 'ಇಳುವರಿ'],
  'sale': ['Sale', 'అమ్మకం', 'बिक्री', 'ಮಾರಾಟ'],
  'problem': ['Pest', 'పురుగు', 'कीट', 'ಕೀಟ'],
  'reports': ['Reports', 'లెక్కలు', 'हिसाब', 'ವರದಿ'],

  // --- Big figures ---
  'investment': ['Total spent', 'మొత్తం ఖర్చు', 'कुल खर्च', 'ಒಟ್ಟು ಖರ್ಚು'],
  'income': ['Income', 'ఆదాయం', 'आमदनी', 'ಆದಾಯ'],
  'production': ['Production', 'దిగుబడి', 'उपज', 'ಇಳುವರಿ'],
  'profit': ['Left in hand', 'మిగిలింది', 'हाथ में बचा', 'ಉಳಿದದ್ದು'],
  'loss': ['Loss', 'నష్టం', 'नुकसान', 'ನಷ್ಟ'],
  'pendingMoney': ['Money to receive', 'రావాల్సిన డబ్బు', 'बकाया पैसा', 'ಬರಬೇಕಾದ ಹಣ'],
  'sold': ['Sold', 'అమ్మింది', 'बेचा', 'ಮಾರಿದ್ದು'],

  // --- Fields ---
  'field': ['Field', 'పొలం', 'खेत', 'ಹೊಲ'],
  'acres': ['acres', 'ఎకరాలు', 'एकड़', 'ಎಕರೆ'],
  'trees': ['trees', 'చెట్లు', 'पेड़', 'ಮರಗಳು'],
  'addField': ['Add field', 'పొలం చేర్చండి', 'खेत जोड़ें', 'ಹೊಲ ಸೇರಿಸಿ'],
  'active': ['Active', 'సాగులో', 'चालू', 'ಚಾಲ್ತಿ'],
  'past': ['Past', 'గతం', 'पुराना', 'ಹಿಂದಿನದು'],
  'newSeason': ['New season', 'కొత్త పంట', 'नई फसल', 'ಹೊಸ ಬೆಳೆ'],
  'allFields': ['All', 'అన్నీ', 'सभी', 'ಎಲ್ಲಾ'],
  'noFields': [
    'Add your first field',
    'మీ మొదటి పొలం చేర్చండి',
    'अपना पहला खेत जोड़ें',
    'ನಿಮ್ಮ ಮೊದಲ ಹೊಲ ಸೇರಿಸಿ',
  ],
  'plantedYear': ['Planted', 'నాటిన సంవత్సరం', 'लगाया', 'ನೆಟ್ಟ ವರ್ಷ'],
  'years': ['years', 'సంవత్సరాలు', 'साल', 'ವರ್ಷ'],

  // --- Seasons ---
  'kharif': ['Kharif', 'ఖరీఫ్', 'खरीफ़', 'ಮುಂಗಾರು'],
  'rabi': ['Rabi', 'రబీ', 'रबी', 'ಹಿಂಗಾರು'],
  'summer': ['Summer', 'వేసవి', 'ज़ायद', 'ಬೇಸಿಗೆ'],
  'orchard': ['Orchard', 'తోట', 'बाग', 'ತೋಟ'],

  // --- Crops ---
  'crop_paddy': ['Paddy', 'వరి', 'धान', 'ಭತ್ತ'],
  'crop_chilli': ['Chilli', 'మిర్చి', 'मिर्च', 'ಮೆಣಸಿನಕಾಯಿ'],
  'crop_cotton': ['Cotton', 'పత్తి', 'कपास', 'ಹತ್ತಿ'],
  'crop_maize': ['Maize', 'మొక్కజొన్న', 'मक्का', 'ಮೆಕ್ಕೆಜೋಳ'],
  'crop_groundnut': ['Groundnut', 'వేరుశనగ', 'मूंगफली', 'ಶೇಂಗಾ'],
  'crop_redgram': ['Red gram', 'కంది', 'अरहर', 'ತೊಗರಿ'],
  'crop_tomato': ['Tomato', 'టమాట', 'टमाटर', 'ಟೊಮೆಟೊ'],
  'crop_onion': ['Onion', 'ఉల్లి', 'प्याज़', 'ಈರುಳ್ಳಿ'],
  'crop_wheat': ['Wheat', 'గోధుమ', 'गेहूं', 'ಗೋಧಿ'],
  'crop_sugarcane': ['Sugarcane', 'చెరకు', 'गन्ना', 'ಕಬ್ಬು'],
  'crop_soybean': ['Soybean', 'సోయాబీన్', 'सोयाबीन', 'ಸೋಯಾಬೀನ್'],
  'crop_mustard': ['Mustard', 'ఆవాలు', 'सरसों', 'ಸಾಸಿವೆ'],
  'crop_gram': ['Gram (chana)', 'శనగ', 'चना', 'ಕಡಲೆ'],
  'crop_vegetables': ['Vegetables', 'కూరగాయలు', 'सब्ज़ियां', 'ತರಕಾರಿ'],
  'crop_mango': ['Mango', 'మామిడి', 'आम', 'ಮಾವು'],
  'crop_banana': ['Banana', 'అరటి', 'केला', 'ಬಾಳೆ'],
  'crop_coconut': ['Coconut', 'కొబ్బరి', 'नारियल', 'ತೆಂಗು'],
  'crop_citrus': ['Lemon / Sweet lime', 'నిమ్మ / బత్తాయి', 'नींबू / मौसंबी', 'ನಿಂಬೆ / ಮೂಸಂಬಿ'],
  'crop_guava': ['Guava', 'జామ', 'अमरूद', 'ಸೀಬೆ'],
  'crop_pomegranate': ['Pomegranate', 'దానిమ్మ', 'अनार', 'ದಾಳಿಂಬೆ'],
  'crop_other': ['Other', 'ఇతర', 'अन्य', 'ಇತರೆ'],

  // --- Expense categories ---
  'exp_seeds': ['Seeds', 'విత్తనాలు', 'बीज', 'ಬೀಜ'],
  'exp_fertilizer': ['Fertilizer', 'ఎరువులు', 'खाद', 'ಗೊಬ್ಬರ'],
  'exp_pesticide': ['Pesticide', 'పురుగు మందు', 'कीटनाशक', 'ಕೀಟನಾಶಕ'],
  'exp_labour': ['Labour', 'కూలీలు', 'मज़दूरी', 'ಕೂಲಿ'],
  'exp_machinery': ['Machinery', 'యంత్రాలు', 'मशीन', 'ಯಂತ್ರ'],
  'exp_irrigation': ['Irrigation', 'నీటి పారుదల', 'सिंचाई', 'ನೀರಾವರಿ'],
  'exp_transport': ['Transport', 'రవాణా', 'ढुलाई', 'ಸಾಗಣೆ'],
  'exp_landPrep': ['Land preparation', 'దుక్కి', 'जुताई', 'ಉಳುಮೆ'],
  'exp_harvesting': ['Harvesting', 'కోత', 'कटाई', 'ಕೊಯ್ಲು'],
  'exp_landRent': ['Land rent (lease)', 'కౌలు', 'ज़मीन किराया', 'ಗುತ್ತಿಗೆ'],
  'exp_loanInterest': ['Loan interest', 'అప్పు వడ్డీ', 'कर्ज़ का ब्याज', 'ಸಾಲದ ಬಡ್ಡಿ'],
  'exp_watchman': ['Watchman', 'కాపలా', 'चौकीदार', 'ಕಾವಲು'],
  'exp_other': ['Other', 'ఇతర', 'अन्य', 'ಇತರೆ'],

  // --- Activities ---
  'act_landPrep': ['Ploughing', 'దుక్కి', 'जुताई', 'ಉಳುಮೆ'],
  'act_sowing': ['Sowing', 'విత్తడం', 'बुवाई', 'ಬಿತ್ತನೆ'],
  'act_transplanting': ['Transplanting', 'నాట్లు', 'रोपाई', 'ನಾಟಿ'],
  'act_irrigation': ['Watering', 'నీళ్లు పెట్టడం', 'पानी देना', 'ನೀರು ಹಾಯಿಸುವುದು'],
  'act_spraying': ['Spraying', 'మందు పిచికారీ', 'छिड़काव', 'ಸಿಂಪಡಣೆ'],
  'act_weeding': ['Weeding', 'కలుపు తీత', 'निराई', 'ಕಳೆ ತೆಗೆಯುವುದು'],
  'act_fertilizing': ['Fertilizing', 'ఎరువు వేయడం', 'खाद डालना', 'ಗೊಬ್ಬರ ಹಾಕುವುದು'],
  'act_harvesting': ['Harvesting', 'కోత', 'कटाई', 'ಕೊಯ್ಲು'],
  'act_pruning': ['Pruning', 'కొమ్మల కత్తిరింపు', 'छंटाई', 'ಸವರುವಿಕೆ'],

  // --- Problems ---
  'prob_pest': ['Pest', 'పురుగు', 'कीट', 'ಕೀಟ'],
  'prob_disease': ['Disease', 'తెగులు', 'रोग', 'ರೋಗ'],
  'prob_heavyRain': ['Heavy rain', 'భారీ వర్షం', 'भारी बारिश', 'ಭಾರೀ ಮಳೆ'],
  'prob_drought': ['Drought', 'కరువు', 'सूखा', 'ಬರ'],
  'prob_hailstorm': ['Hailstorm', 'వడగళ్లు', 'ओले', 'ಆಲಿಕಲ್ಲು'],
  'prob_strongWind': ['Strong wind', 'గాలివాన', 'तेज़ हवा', 'ಬಿರುಗಾಳಿ'],

  // --- Units ---
  'unit_quintal': ['Quintal', 'క్వింటాల్', 'क्विंटल', 'ಕ್ವಿಂಟಾಲ್'],
  'unit_kg': ['Kg', 'కిలో', 'किलो', 'ಕೆಜಿ'],
  'unit_tonne': ['Tonne', 'టన్ను', 'टन', 'ಟನ್'],
  'unit_bag': ['Bag', 'బస్తా', 'बोरी', 'ಚೀಲ'],

  // --- Payment & grade ---
  'paid': ['Paid', 'డబ్బు వచ్చింది', 'पैसा मिला', 'ಹಣ ಬಂದಿದೆ'],
  'pending': ['Pending', 'బాకీ', 'बकाया', 'ಬಾಕಿ'],
  'markPaid': ['Money received', 'డబ్బు వచ్చింది', 'पैसा मिल गया', 'ಹಣ ಬಂತು'],
  'grade_a': ['Good', 'మంచి', 'अच्छा', 'ಉತ್ತಮ'],
  'grade_b': ['Medium', 'మధ్యస్థం', 'मध्यम', 'ಮಧ್ಯಮ'],
  'grade_c': ['Low', 'తక్కువ', 'कम', 'ಕಡಿಮೆ'],

  // --- Questions (shown big and also spoken) ---
  'qWhichCrop': ['Which crop?', 'ఏ పంట?', 'कौन सी फसल?', 'ಯಾವ ಬೆಳೆ?'],
  'qWhichSeason': ['Which season?', 'ఏ సీజన్?', 'कौन सा मौसम?', 'ಯಾವ ಹಂಗಾಮು?'],
  'qHowManyAcres': ['How many acres?', 'ఎన్ని ఎకరాలు?', 'कितने एकड़?', 'ಎಷ್ಟು ಎಕರೆ?'],
  'qHowManyTrees': ['How many trees?', 'ఎన్ని చెట్లు?', 'कितने पेड़?', 'ಎಷ್ಟು ಮರಗಳು?'],
  'qWhichField': ['Which field?', 'ఏ పొలం?', 'कौन सा खेत?', 'ಯಾವ ಹೊಲ?'],
  'qWhatExpense': ['Spent on what?', 'దేనికి ఖర్చు?', 'किस पर खर्च?', 'ಯಾವುದಕ್ಕೆ ಖರ್ಚು?'],
  'qWhatWork': ['What work?', 'ఏ పని?', 'कौन सा काम?', 'ಯಾವ ಕೆಲಸ?'],
  'qWhatProblem': ['What problem?', 'ఏ సమస్య?', 'क्या समस्या?', 'ಏನು ಸಮಸ್ಯೆ?'],
  'qHowMuchMoney': ['How much money?', 'ఎంత డబ్బు?', 'कितना पैसा?', 'ಎಷ್ಟು ಹಣ?'],
  'qHowMuchCrop': ['How much crop?', 'ఎంత పంట?', 'कितनी फसल?', 'ಎಷ್ಟು ಬೆಳೆ?'],
  'qPrice': ['Price for one', 'ఒక్కదానికి ధర', 'एक का भाव', 'ಒಂದರ ಬೆಲೆ'],
  'qBuyer': ['Buyer name', 'కొనుగోలుదారు పేరు', 'खरीदार का नाम', 'ಖರೀದಿದಾರರ ಹೆಸರು'],
  'qPayment': ['Money received?', 'డబ్బు వచ్చిందా?', 'पैसा मिला?', 'ಹಣ ಬಂತಾ?'],
  'qQuality': ['Quality?', 'నాణ్యత?', 'गुणवत्ता?', 'ಗುಣಮಟ್ಟ?'],
  'qWhatToRecord': [
    'What should I record?',
    'ఏమి నమోదు చేయాలి?',
    'क्या लिखना है?',
    'ಏನು ದಾಖಲಿಸಬೇಕು?',
  ],

  // --- Labour calculator ---
  'workers': ['Workers', 'కూలీలు', 'मज़दूर', 'ಕೂಲಿಗಳು'],
  'days': ['Days', 'రోజులు', 'दिन', 'ದಿನಗಳು'],
  'wage': ['Wage / day', 'రోజు కూలి', 'रोज़ की मज़दूरी', 'ದಿನದ ಕೂಲಿ'],
  'total': ['Total', 'మొత్తం', 'कुल', 'ಒಟ್ಟು'],

  // --- Actions ---
  'save': ['Save', 'దాచండి', 'सहेजें', 'ಉಳಿಸಿ'],
  'ok': ['OK', 'సరే', 'ठीक है', 'ಸರಿ'],

  // --- Account copy (one-time notice) ---
  'syncNotice': [
    'Your records are kept safe in your Kissan Mithar account, so they are not lost if you change phone. Kissan Mithar staff can see them to help you.',
    'మీ రికార్డులు మీ కిసాన్ మిత్ర ఖాతాలో భద్రంగా ఉంచబడతాయి — ఫోన్ మారినా పోవు. మీకు సహాయం చేయడానికి కిసాన్ మిత్ర సిబ్బంది వీటిని చూడగలరు.',
    'आपका हिसाब आपके किसान मित्र खाते में सुरक्षित रखा जाता है — फ़ोन बदलने पर भी नहीं खोता. आपकी मदद के लिए किसान मित्र के कर्मचारी इसे देख सकते हैं.',
    'ನಿಮ್ಮ ಲೆಕ್ಕಗಳು ನಿಮ್ಮ ಕಿಸಾನ್ ಮಿತ್ರ ಖಾತೆಯಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿರುತ್ತವೆ — ಫೋನ್ ಬದಲಿಸಿದರೂ ಕಳೆದುಹೋಗುವುದಿಲ್ಲ. ನಿಮಗೆ ಸಹಾಯ ಮಾಡಲು ಕಿಸಾನ್ ಮಿತ್ರ ಸಿಬ್ಬಂದಿ ಇವುಗಳನ್ನು ನೋಡಬಹುದು.',
  ],
  'saved': ['Saved ✓', 'సేవ్ అయింది ✓', 'सेव हो गया ✓', 'ಉಳಿಸಲಾಗಿದೆ ✓'],
  'next': ['Next', 'తర్వాత', 'आगे', 'ಮುಂದೆ'],
  'skip': ['Skip', 'వదిలేయండి', 'छोड़ें', 'ಬಿಡಿ'],
  'yes': ['Yes, save', 'అవును, సేవ్', 'हाँ, सेव करें', 'ಹೌದು, ಉಳಿಸಿ'],
  'edit': ['Change', 'మార్చండి', 'बदलें', 'ಬದಲಿಸಿ'],
  'tryAgain': ['Speak again', 'మళ్ళీ చెప్పండి', 'फिर से बोलें', 'ಮತ್ತೆ ಹೇಳಿ'],
  'delete': ['Delete', 'తొలగించు', 'हटाएं', 'ಅಳಿಸಿ'],
  'cancel': ['Cancel', 'వద్దు', 'रद्द करें', 'ರದ್ದು'],
  'listen': ['Listen', 'వినండి', 'सुनें', 'ಕೇಳಿ'],
  'billPhoto': ['Bill photo', 'బిల్లు ఫోటో', 'बिल फ़ोटो', 'ಬಿಲ್ ಫೋಟೋ'],
  'photo': ['Photo', 'ఫోటో', 'फ़ोटो', 'ಫೋಟೋ'],
  'deleteAsk': ['Delete this?', 'దీన్ని తొలగించాలా?', 'इसे हटाएं?', 'ಇದನ್ನು ಅಳಿಸಬೇಕೆ?'],
  'today': ['Today', 'ఈరోజు', 'आज', 'ಇಂದು'],
  'recent': ['Recent', 'ఇటీవలివి', 'हाल के', 'ಇತ್ತೀಚಿನವು'],
  'noRecords': [
    'No records yet',
    'ఇంకా నమోదు లేదు',
    'अभी कुछ नहीं लिखा',
    'ಇನ್ನೂ ದಾಖಲೆ ಇಲ್ಲ',
  ],
  'byCrop': ['Crop-wise', 'పంట వారీగా', 'फसल के हिसाब से', 'ಬೆಳೆವಾರು'],
  'whereMoneyWent': ['Where money went', 'డబ్బు ఎక్కడ ఖర్చైంది', 'पैसा कहाँ गया', 'ಹಣ ಎಲ್ಲಿ ಹೋಯಿತು'],

  // --- Voice ---
  'tapMic': ['Tap and speak', 'నొక్కి మాట్లాడండి', 'दबाकर बोलें', 'ಒತ್ತಿ ಮಾತನಾಡಿ'],
  'listening': ['Listening…', 'వింటున్నాను…', 'सुन रहा हूँ…', 'ಕೇಳುತ್ತಿದ್ದೇನೆ…'],
  'didntUnderstand': [
    'Sorry, please say it again',
    'క్షమించండి, మళ్ళీ చెప్పండి',
    'माफ़ कीजिए, फिर से बोलिए',
    'ಕ್ಷಮಿಸಿ, ಮತ್ತೆ ಹೇಳಿ',
  ],
  'isThisRight': ['Is this right?', 'ఇది సరైనదేనా?', 'क्या यह सही है?', 'ಇದು ಸರಿಯೇ?'],
  'voiceUnavailable': [
    'Voice is not available on this phone. Use the buttons.',
    'ఈ ఫోన్‌లో వాయిస్ పనిచేయదు. బటన్లు వాడండి.',
    'इस फ़ोन पर आवाज़ नहीं चलती. बटन इस्तेमाल करें.',
    'ಈ ಫೋನ್‌ನಲ್ಲಿ ಧ್ವನಿ ಕೆಲಸ ಮಾಡುವುದಿಲ್ಲ. ಬಟನ್ ಬಳಸಿ.',
  ],
  'exampleSay': ['You can say', 'ఇలా చెప్పవచ్చు', 'ऐसे बोलें', 'ಹೀಗೆ ಹೇಳಬಹುದು'],
  'ex1': [
    'Bought urea for 1,200',
    'యూరియా 1200 కి కొన్నాను',
    '1200 का यूरिया खरीदा',
    '1200 ಕ್ಕೆ ಯೂರಿಯಾ ಖರೀದಿಸಿದೆ',
  ],
  'ex2': [
    'Paid labour 2,000',
    'కూలీలకు 2,000 ఇచ్చాను',
    'मज़दूरों को 2000 दिए',
    'ಕೂಲಿಗೆ 2000 ಕೊಟ್ಟೆ',
  ],
  'ex3': [
    'Sold 20 quintals at 2,500',
    '20 క్వింటాళ్ల ధాన్యం 2500 కి అమ్మాను',
    '20 क्विंटल 2500 में बेचा',
    '20 ಕ್ವಿಂಟಾಲ್ 2500 ಕ್ಕೆ ಮಾರಿದೆ',
  ],
  'ex4': [
    '10 workers, 500 each',
    'పది మంది కూలీలు, మనిషికి ఐదు వందలు',
    'दस मज़दूर, हर एक को पाँच सौ',
    'ಹತ್ತು ಕೂಲಿಗಳು, ಒಬ್ಬರಿಗೆ ಐನೂರು',
  ],

  // --- Money still to come ---
  'dueFrom': ['{0} still has to pay', '{0} ఇంకా ఇవ్వాలి', '{0} से पैसा आना बाकी', '{0} ಇನ್ನೂ ಕೊಡಬೇಕು'],
  'someBuyer': ['Buyer', 'కొనుగోలుదారు', 'खरीदार', 'ಖರೀದಿದಾರ'],
  'daysWaiting': ['{0} days waiting', '{0} రోజులుగా', '{0} दिन से', '{0} ದಿನಗಳಿಂದ'],
  'partPaid': ['Part received', 'కొంత వచ్చింది', 'कुछ पैसा मिला', 'ಸ್ವಲ್ಪ ಬಂತು'],
  'qHowMuchCame': ['How much money came?', 'ఎంత డబ్బు వచ్చింది?', 'कितना पैसा मिला?', 'ಎಷ್ಟು ಹಣ ಬಂತು?'],
  'receivedSoFar': ['Received {0}', '{0} వచ్చింది', '{0} मिला', '{0} ಬಂತು'],
  'stillDue': ['Still to come', 'ఇంకా రావాలి', 'अभी आना है', 'ಇನ್ನೂ ಬರಬೇಕು'],

  // --- Money you owe (bought on credit) ---
  'qPaidNow': ['Did you pay?', 'డబ్బు ఇచ్చేశారా?', 'पैसे दे दिए?', 'ಹಣ ಕೊಟ್ಟಾಯಿತೇ?'],
  'paidNow': ['Paid now', 'ఇప్పుడే ఇచ్చాను', 'अभी दे दिए', 'ಈಗಲೇ ಕೊಟ್ಟೆ'],
  'payLater': ['Pay later (credit)', 'తర్వాత ఇస్తా (అరువు)', 'बाद में (उधार)', 'ನಂತರ ಕೊಡುವೆ (ಉದ್ರಿ)'],
  'qShop': ['Which shop?', 'ఏ షాపు?', 'कौन सी दुकान?', 'ಯಾವ ಅಂಗಡಿ?'],
  'newName': ['New name', 'కొత్త పేరు', 'नया नाम', 'ಹೊಸ ಹೆಸರು'],
  'someShop': ['the shop', 'షాపు', 'दुकान', 'ಅಂಗಡಿ'],
  'youOweTo': ['You owe {0}', '{0} కి ఇవ్వాలి', '{0} को देना बाकी', '{0} ಗೆ ಕೊಡಬೇಕು'],
  'toReceive': ['To receive', 'రావాలి', 'मिलना है', 'ಬರಬೇಕು'],
  'youOwe': ['You owe', 'ఇవ్వాలి', 'देना है', 'ಕೊಡಬೇಕು'],
  'paidAll': ['Paid in full', 'మొత్తం ఇచ్చేశా', 'पूरा दे दिया', 'ಪೂರ್ತಿ ಕೊಟ್ಟೆ'],
  'paidPart': ['Paid some', 'కొంత ఇచ్చా', 'कुछ दिया', 'ಸ್ವಲ್ಪ ಕೊಟ್ಟೆ'],
  'qHowMuchPaid': ['How much did you pay?', 'ఎంత ఇచ్చారు?', 'कितना दिया?', 'ಎಷ್ಟು ಕೊಟ್ಟಿರಿ?'],
  'paidSoFar': ['Paid {0}', '{0} ఇచ్చారు', '{0} दिए', '{0} ಕೊಟ್ಟಿದ್ದೀರಿ'],
  'stillToPay': ['Still to pay', 'ఇంకా ఇవ్వాలి', 'अभी देना है', 'ಇನ್ನೂ ಕೊಡಬೇಕು'],
  'daysSince': ['{0} days', '{0} రోజులు', '{0} दिन', '{0} ದಿನ'],

  // --- Shared expenses ---
  'wholeFarm': ['Whole farm', 'మొత్తం పొలం', 'पूरा खेत', 'ಇಡೀ ಹೊಲ'],
  'manyFields': ['Some fields', 'కొన్ని పొలాలు', 'कुछ खेत', 'ಕೆಲವು ಹೊಲಗಳು'],
  'pickFields': [
    'Tap each field, then “Next”',
    'ప్రతి పొలం నొక్కి, “తర్వాత” నొక్కండి',
    'हर खेत दबाएं, फिर “आगे” दबाएं',
    'ಪ್ರತಿ ಹೊಲ ಒತ್ತಿ, ನಂತರ “ಮುಂದೆ” ಒತ್ತಿ',
  ],
  'splitByAcres': ['Shared by acres', 'ఎకరాల ప్రకారం పంచాం', 'एकड़ के हिसाब से बाँटा', 'ಎಕರೆ ಪ್ರಕಾರ ಹಂಚಿದೆ'],
  'fieldsCount': ['{0} fields', '{0} పొలాలు', '{0} खेत', '{0} ಹೊಲಗಳು'],

  // --- Whole-lot sale (orchard contract) ---
  'qHowSold': ['How did you sell?', 'ఎలా అమ్మారు?', 'कैसे बेचा?', 'ಹೇಗೆ ಮಾರಿದಿರಿ?'],
  'byWeight': ['By weight', 'తూకం ప్రకారం', 'तौल से', 'ತೂಕದ ಪ್ರಕಾರ'],
  'lumpSale': ['Whole lot / contract', 'గుత్తకు / మొత్తంగా', 'ठेके पर / पूरा', 'ಗುತ್ತಿಗೆಗೆ / ಪೂರ್ತಿ'],
  'lumpSaleShort': ['Whole-lot sale', 'గుత్త అమ్మకం', 'ठेके पर बिक्री', 'ಗುತ್ತಿಗೆ ಮಾರಾಟ'],
  'qDealMoney': ['Money for the whole deal', 'మొత్తం బేరం ఎంత?', 'पूरा सौदा कितने का?', 'ಒಟ್ಟು ವ್ಯವಹಾರ ಎಷ್ಟು?'],
  'qAdvance': ['Advance received', 'అడ్వాన్స్ ఎంత వచ్చింది?', 'बयाना कितना मिला?', 'ಮುಂಗಡ ಎಷ್ಟು ಬಂತು?'],

  // --- First visit ---
  'firstStep': ['First, add your field', 'ముందు మీ పొలం చేర్చండి', 'पहले अपना खेत जोड़ें', 'ಮೊದಲು ನಿಮ್ಮ ಹೊಲ ಸೇರಿಸಿ'],
  'firstStepHint': [
    'Tell us the crop and acres. Then write every rupee you spend and earn.',
    'పంట, ఎకరాలు చెప్పండి. తర్వాత ప్రతి ఖర్చు, ప్రతి ఆదాయం రాసుకోండి.',
    'फसल और एकड़ बताइए. फिर हर खर्च और कमाई लिखिए.',
    'ಬೆಳೆ, ಎಕರೆ ತಿಳಿಸಿ. ನಂತರ ಪ್ರತಿ ಖರ್ಚು, ಆದಾಯ ಬರೆಯಿರಿ.',
  ],
  'enterAmountFirst': ['Enter the money first', 'ముందు డబ్బు ఎంతో వేయండి', 'पहले रकम डालिए', 'ಮೊದಲು ಹಣ ಹಾಕಿ'],

  // --- Spoken report ---
  'sayInvestment': [
    'Total spent {0} rupees.',
    'మొత్తం ఖర్చు {0} రూపాయలు.',
    'कुल खर्च {0} रुपये.',
    'ಒಟ್ಟು ಖರ್ಚು {0} ರೂಪಾಯಿ.',
  ],
  'sayPending': [
    'Still to come from buyers: {0} rupees.',
    'ఇంకా రావాల్సిన డబ్బు {0} రూపాయలు.',
    'खरीदारों से अभी {0} रुपये आने बाकी हैं.',
    'ಇನ್ನೂ ಬರಬೇಕಾದ ಹಣ {0} ರೂಪಾಯಿ.',
  ],
  'sayProduction': [
    'Production {0} quintals.',
    'దిగుబడి {0} క్వింటాళ్లు.',
    'उपज {0} क्विंटल.',
    'ಇಳುವರಿ {0} ಕ್ವಿಂಟಾಲ್.',
  ],
  'sayIncome': [
    'Total income {0} rupees.',
    'మొత్తం ఆదాయం {0} రూపాయలు.',
    'कुल आमदनी {0} रुपये.',
    'ಒಟ್ಟು ಆದಾಯ {0} ರೂಪಾಯಿ.',
  ],
  'sayProfit': [
    'After all spending, {0} rupees is left in your hand.',
    'అన్ని ఖర్చులు పోను మీ చేతికి {0} రూపాయలు మిగిలాయి.',
    'सब खर्च के बाद आपके हाथ में {0} रुपये बचे.',
    'ಎಲ್ಲಾ ಖರ್ಚು ಕಳೆದು ನಿಮ್ಮ ಕೈಗೆ {0} ರೂಪಾಯಿ ಉಳಿದಿದೆ.',
  ],
  'sayLoss': [
    'You had a loss of {0} rupees.',
    'మీకు {0} రూపాయల నష్టం వచ్చింది.',
    'आपको {0} रुपये का नुकसान हुआ.',
    'ನಿಮಗೆ {0} ರೂಪಾಯಿ ನಷ್ಟವಾಗಿದೆ.',
  ],
  'sayOwe': [
    'You still owe shops {0} rupees.',
    'షాపులకు ఇంకా {0} రూపాయలు ఇవ్వాలి.',
    'दुकानों को अभी {0} रुपये देने हैं.',
    'ಅಂಗಡಿಗಳಿಗೆ ಇನ್ನೂ {0} ರೂಪಾಯಿ ಕೊಡಬೇಕು.',
  ],
  'saySaved': ['Saved.', 'సేవ్ అయింది.', 'सेव हो गया.', 'ಉಳಿಸಲಾಗಿದೆ.'],
};

int _index(AppLanguage lang) {
  switch (lang) {
    case AppLanguage.english:
      return 0;
    case AppLanguage.telugu:
      return 1;
    case AppLanguage.hindi:
      return 2;
    case AppLanguage.kannada:
      return 3;
  }
}

/// Looks up Farm Records text in the farmer's language.
class FrText {
  final AppLanguage lang;
  const FrText(this.lang);

  String call(String key, [List<Object?> args = const []]) {
    final entry = _t[key];
    var s = entry == null ? key : entry[_index(lang)];
    for (var i = 0; i < args.length; i++) {
      s = s.replaceAll('{$i}', '${args[i]}');
    }
    return s;
  }

  String crop(String cropId) => call('crop_$cropId');
  String season(Season s) => call(s.name);
  String expense(ExpenseCategory c) => call('exp_${c.name}');
  String activity(ActivityType a) => call('act_${a.name}');
  String problem(ProblemType p) => call('prob_${p.name}');
  String unit(QuantityUnit u) => call('unit_${u.name}');
  String grade(Grade g) => call('grade_${g.name}');
  String kind(RecordKind k) => call(k.name);

  /// Speech-recognition locale for speech_to_text.
  String get speechLocale {
    switch (lang) {
      case AppLanguage.telugu:
        return 'te_IN';
      case AppLanguage.hindi:
        return 'hi_IN';
      case AppLanguage.kannada:
        return 'kn_IN';
      case AppLanguage.english:
        return 'en_IN';
    }
  }

  /// Locale for speech_to_text.listen: browsers want 'te-IN', phones 'te_IN'.
  String get listenLocale =>
      kIsWeb ? speechLocale.replaceAll('_', '-') : speechLocale;

  /// TTS voice for flutter_tts.
  String get ttsLocale => speechLocale.replaceAll('_', '-');
}

final frTextProvider = Provider<FrText>((ref) {
  return FrText(ref.watch(languageNotifierProvider));
});

final _rupees = NumberFormat.decimalPattern('en_IN');

/// ₹1,00,000 style (Indian grouping).
String rupees(double v) => '₹${_rupees.format(v.round())}';

/// Plain number for speech, e.g. 100000 → "1,00,000".
String plainAmount(double v) => _rupees.format(v.round());

/// Quantity without needless decimals: 40 → "40", 2.5 → "2.5".
String qty(double v) {
  if (v == v.roundToDouble()) return v.toStringAsFixed(0);
  return v.toStringAsFixed(v * 10 == (v * 10).roundToDouble() ? 1 : 2);
}

// --- Pictures for each choice (shown big so the farmer need not read) ---

String seasonEmoji(Season s) {
  switch (s) {
    case Season.kharif:
      return '🌧️';
    case Season.rabi:
      return '❄️';
    case Season.summer:
      return '☀️';
    case Season.orchard:
      return '🌳';
  }
}

String expenseEmoji(ExpenseCategory c) {
  switch (c) {
    case ExpenseCategory.seeds:
      return '🌱';
    case ExpenseCategory.fertilizer:
      return '🧪';
    case ExpenseCategory.pesticide:
      return '🧴';
    case ExpenseCategory.labour:
      return '👩‍🌾';
    case ExpenseCategory.machinery:
      return '🚜';
    case ExpenseCategory.irrigation:
      return '💧';
    case ExpenseCategory.transport:
      return '🚚';
    case ExpenseCategory.landPrep:
      return '⛏️';
    case ExpenseCategory.harvesting:
      return '🌾';
    case ExpenseCategory.landRent:
      return '📜';
    case ExpenseCategory.loanInterest:
      return '🏦';
    case ExpenseCategory.watchman:
      return '🔦';
    case ExpenseCategory.other:
      return '🧾';
  }
}

String activityEmoji(ActivityType a) {
  switch (a) {
    case ActivityType.landPrep:
      return '🚜';
    case ActivityType.sowing:
      return '🌱';
    case ActivityType.transplanting:
      return '🌿';
    case ActivityType.irrigation:
      return '💧';
    case ActivityType.spraying:
      return '💨';
    case ActivityType.weeding:
      return '🪴';
    case ActivityType.fertilizing:
      return '🧪';
    case ActivityType.harvesting:
      return '🌾';
    case ActivityType.pruning:
      return '✂️';
  }
}

String problemEmoji(ProblemType p) {
  switch (p) {
    case ProblemType.pest:
      return '🐛';
    case ProblemType.disease:
      return '🍂';
    case ProblemType.heavyRain:
      return '🌧️';
    case ProblemType.drought:
      return '🏜️';
    case ProblemType.hailstorm:
      return '🧊';
    case ProblemType.strongWind:
      return '🌪️';
  }
}

String unitEmoji(QuantityUnit u) {
  switch (u) {
    case QuantityUnit.quintal:
      return '⚖️';
    case QuantityUnit.kg:
      return '🪨';
    case QuantityUnit.tonne:
      return '🚛';
    case QuantityUnit.bag:
      return '🛍️';
  }
}

String kindEmoji(RecordKind k) {
  switch (k) {
    case RecordKind.expense:
      return '💸';
    case RecordKind.activity:
      return '👩‍🌾';
    case RecordKind.harvest:
      return '🧺';
    case RecordKind.sale:
      return '💰';
    case RecordKind.problem:
      return '🐛';
  }
}

/// Picture for a saved record (most specific first).
String recordEmoji(FarmRecord r) {
  if (r.kind == RecordKind.sale && r.lumpSum) return '🤝';
  if (r.expenseCategory != null) return expenseEmoji(r.expenseCategory!);
  if (r.activityType != null) return activityEmoji(r.activityType!);
  if (r.problemType != null) return problemEmoji(r.problemType!);
  return kindEmoji(r.kind);
}

/// Short label for a saved record.
String recordLabel(FarmRecord r, FrText t) {
  if (r.kind == RecordKind.sale && r.lumpSum) return t('lumpSaleShort');
  if (r.expenseCategory != null) return t.expense(r.expenseCategory!);
  if (r.activityType != null) return t.activity(r.activityType!);
  if (r.problemType != null) return t.problem(r.problemType!);
  return t.kind(r.kind);
}
