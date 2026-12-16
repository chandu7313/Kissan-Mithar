# KM 360 Telugu voice benchmark

Measures how well KM 360 hears Telugu farmers and how it answers them, using the same server code as production.

## What is in it

`cases.json` holds 100 sentences in Telangana Telugu:

| Set | Count | What it checks |
|---|---|---|
| conversational | 50 | Everyday farmer questions, Telangana words (జేయాలె, సేను, కూలోళ్లు) and Jogulamba Gadwal places |
| vocabulary | 20 | Fertilizer, chemical and bio-input names, and amounts (ఇరవై ఐదు కిలోల డీఏపీ) |
| mixed | 10 | Telugu with English words (నా cotton field లో pink bollworm) |
| noisy | 10 | Ten of the above with white hiss, low rumble (wind, motor pump) or other people talking, at 10 and 5 dB |
| ambiguous | 10 | Unfinished or unclear questions. KM 360 should ask back, not give an amount |

`entities` are the critical words each sentence must be heard with (crop, chemical, amount, place). `a|b` lists accepted spellings.

The sentences are a draft. A native Telangana Telugu speaker should review them before the results are relied on.

## Running it

It calls Gemini, which is paid: about 100 voice, 100 transcription and 100 chat requests for the full set.

- **From GitHub (uses the stored key):** go to Actions, then **KM 360 voice benchmark**, then **Run workflow**. The report appears in the run summary. The clips and results are attached to the run.
- **Locally:**

  ```
  GEMINI_API_KEY=... DATABASE_URL=postgresql://x:x@127.0.0.1:1/x npm run bench:voice -- --limit 10
  ```

| Option | Meaning |
|---|---|
| `--limit N` | Run only the first N sentences |
| `--only noisy,mixed` | Run only these sets |
| `--no-chat` | Run speech-to-text only (about a third of the cost) |
| `--audio-dir DIR` | Use real recordings named by case id (`conv-01.wav`, `.m4a`, ...). Noisy cases reuse their `sameSpeechAs` recording |
| `--out DIR` | Where to write results (default `bench/voice/results/<time>`) |

## Reading the results

- **Synthetic audio is not real farmer speech.** Without `--audio-dir`, each sentence is spoken by KM 360's own voice: clean, standard accent. That tests the pipeline and its speed, not real-world hearing. Record farmers for real numbers.
- **WER and CER.** WER counts a Telangana spelling written in standard Telugu (జేయాలె → చేయాలి) as a whole wrong word, so CER is the fairer figure for Telugu.
- **Critical words heard.** This is the number that matters most: a wrong crop, chemical or amount is worse than a wrong ending.
- **Unclear questions.** These should be answered with a question back (`?`) and no amount.
- **`ratings.csv`.** Give the clips to farmers or field staff to rate naturalness and pronunciation from 1 to 5, and the pace.
