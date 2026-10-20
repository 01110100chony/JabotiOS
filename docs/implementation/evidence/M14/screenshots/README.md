# M14 screenshots

Actual Chromium screenshots of the production build at application SHA
`45733bb5dd8e17881d47650193d2999ef8a0acd4`, using the disposable M14 provider
and synthetic browser-test data. They are screenshots, not generated mockups.

- `analytics-320.png`: narrow phone; one column, wrapped navigation, six cards.
- `analytics-390.png`: phone; native date inputs and compact actionable overview.
- `analytics-768.png`: tablet; two columns and preserved period/snapshot labels.
- `analytics-1440.png`: desktop; three columns and six cards.
- `analytics-finance-390.png`: explicitly requested financial group, eight
  cards, first native composition disclosure open; missing fee coverage is
  "Sem base" rather than zero.
- `analytics-worker-390.png`: three assigned operational indicators; no broad
  tenant totals or financial values.

All four widths and both additional pages were checked for horizontal overflow
and visually inspected.
The M14 browser case also verifies requested group loading, keyboard disclosure,
exact CSV parameters, anonymous denial, WORKER denial and MANAGER access. Captures
reflect the fixture state at the moment of the report, not real customer data.

Repository file links require local workspace access. Image payloads were also
sent in the conversation because the user is viewing through remote ChatGPT;
remote-client rendering was not independently confirmed.
