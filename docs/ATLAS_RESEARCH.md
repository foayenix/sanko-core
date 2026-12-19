# African plant research names

Open /atlas/ for discovery, or /atlas/#nigeria for the Nigerian shortlist. The public catalogue and the research collection answer different questions. A botanical string in a publication can lead to useful fieldwork before anyone has established its accepted name.

## First collection, 18 December 2026

The 30 papers cover 11 African countries. Thirteen concern Nigeria, including one comparative fern survey for which only Nigerian presences are indexed. Sources include surveys, inventories, laboratory papers and a review. These are selected tables, not a systematic review or a complete transcription. No clinical findings are inferred.

| Measure | Count |
| --- | ---: |
| Rows with source and table | 2,130 |
| Distinct two-word botanical spellings | 1,302 |
| Same spelling as an accepted name in the public catalogue | 243 |
| Other spelling recorded in the public catalogue's source rows | 32 |
| No exact match in either set | 1,027 |
| Within one character edit of an accepted name, included in the 1,027 | 20 |
| Nigerian spellings | 415 |
| Nigerian spellings without either exact match | 249 |
| Of those, with a reported specimen or accession code in a Nigerian paper | 78 |

The existing 447 accepted names and 1,042 local names remain unchanged. Do not sum those totals with the new search results. The same taxon can have several spellings. Neither an exact match nor a voucher identifier proves a specimen determination. The shortlist is an invitation to check the source. It is not a ranking of plants.

## Follow one lead

Search for **Faru** and open *Lannea acida*. The [2018 Katsina survey](https://doi.org/10.5897/JMPR2018.6637) reports SSK172 in Table 2. A [2020 Katsina paper](https://doi.org/10.26538/tjnpr/v4i9.21) reports KT19 in Table 2. Both print Faru. The author strings differ. Check the original determinations and whether the collections are independent before counting corroboration. A survey location alone cannot establish the language of a label.

The shortlist CSV contains 84 rows for 78 spellings. Six appear in two of these Nigerian papers with codes. Compare those rows first, then verify the five spellings on the shortlist within one character of a catalogue name. Check all names, including apparent exact matches, against full authorities and vouchers. A one-letter difference never triggers an automatic correction.

## Data contract

The open source register and selected factual observations live in [papers.json](../sanko-landing%20page/public/atlas/papers.json). Each paper stores author credit, title, year, DOI, source URL, study setting, type and attribution licence. Each entry is an array in this order.

1. Botanical spelling, reduced to genus and second word without authorship or infraspecific rank.
2. Table number. The spelling within the table and optional specimen code locate the source.
3. Optional local label. Multi-label or unclear cells may be omitted. Publication spelling and diacritics can contain errors.
4. Optional language from a labelled column, row or legend. Blank means unassigned in this extract. Abbreviations may be expanded according to the paper.
5. Optional published voucher or accession code.

Only facts and bibliographic metadata were extracted. The columns are reordered and filtered. No source prose, formulas, doses, coordinates or participant data are hosted. Source licences appear beside each paper. Where no version was established, the link points to the article's attribution statement. This collection is provisional, including the transcriptions and language tags. Search folds accents but displays stored text.

The source list does not feed data/plants, data/literature, clinical evidence profiles, training or practitioner lookups. A paper here is a bibliographic lead. It has not been screened into the verified literature index or checked comprehensively for subsequent corrections and retractions.

## Rebuild and review

Run `npm run atlas:build` after changing the source list or resolver inputs. It regenerates catalogue.json from eligible, taxonomy-checked rows of active included surveys and flags spelling neighbours. Run `npm run atlas:check` and `npm test` before committing. The tests reject unexpected fields, repeated DOIs, duplicate rows, missing table locators and genus-only examples.

For a new reference, check the paper, its licence, any retraction notice, original table, language column, botanical authorities and specimen numbers. Preserve conflicting readings. Move suitable primary surveys through the existing [plant mapping review](../data/plants/README.md) with taxonomy checks before they can change the catalogue. The [literature review process](LITERATURE_COORDINATOR_RUNBOOK.md) is separate. A model cannot record a human review decision.
