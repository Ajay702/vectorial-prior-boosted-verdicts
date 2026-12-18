# Data attribution

`data/raw/` holds one unmodified file from **The Upworthy Research Archive**:

- `upworthy-archive-exploratory-packages-03.12.2020.csv` (https://osf.io/download/3vqmp/)

Source: OSF project jd64p, https://osf.io/jd64p/ and https://upworthy.natematias.com

Citation: J. Nathan Matias, Kevin Munger, Marianne Aubin Le Quere and Charles Ebersole.
"The Upworthy Research Archive, a time series of 32,487 experiments in U.S. media."
Scientific Data 8, 195 (2021). https://doi.org/10.1038/s41597-021-00934-7

Licence: Creative Commons Attribution 4.0 International (CC BY 4.0),
https://creativecommons.org/licenses/by/4.0/

Changes: none to the file. The engine filters it at load time (`engine/src/data.ts`): tests
created 2013-06-25 to 2014-01-10 are dropped (the archive's documented randomisation problem),
duplicate packages and packages with no clicks are dropped, and each test is reduced to its
first package (A) and the first later package with the same image and a different headline (B).
The file holds aggregate clicks and impressions per package only, no individual-level data.

`data/sample-panel.csv` is synthetic (seeded, `engine/scripts/make-sample-panel.ts`), not
from the archive.
