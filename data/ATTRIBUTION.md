# Data attribution

`data/raw/` holds two unmodified files from **The Upworthy Research Archive**:

- `upworthy-archive-exploratory-packages-03.12.2020.csv` (https://osf.io/download/3vqmp/)
- `upworthy-archive-holdout-packages-03.12.2020.csv` (https://osf.io/download/ynf3k/)

Source: OSF project jd64p, https://osf.io/jd64p/ and https://upworthy.natematias.com

Citation: J. Nathan Matias, Kevin Munger, Marianne Aubin Le Quere and Charles Ebersole.
"The Upworthy Research Archive, a time series of 32,487 experiments in U.S. media."
Scientific Data 8, 195 (2021). https://doi.org/10.1038/s41597-021-00934-7

Licence: Creative Commons Attribution 4.0 International (CC BY 4.0),
https://creativecommons.org/licenses/by/4.0/

Changes: none to the files. The engine filters them at load time (engine/verdict/data.py):
tests created 2013-06-25 to 2014-01-10 are dropped (the archive's documented randomization
problem), duplicate packages are dropped, and only control-vs-first-text-only-variant pairs
(same image, different headline) are kept. The data contain aggregate clicks and impressions
per package only, no individual-level data.
