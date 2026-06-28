# YouTube Opportunity Radar

The radar is an evidence-first research workflow at:

```text
/youtube-opportunities
```

It is intentionally isolated from the existing Tutor Co-Pilot workflow.

## What It Does

1. **Query Scout** converts a commercial objective and creator profile into
   distinct YouTube searches.
2. **Evidence Collector** uses the official YouTube Data API to collect video,
   channel, velocity, breakout, and comment evidence.
3. **Unmet-Needs Miner** identifies repeated viewer problems and format gaps
   without treating popularity as proof of unmet demand.
4. **Channel Strategist** creates narrow, testable channel theses.
5. **Evidence Auditor** validates citations, penalizes unsupported claims, and
   can reject every idea.
6. A deterministic weighted score ranks only the surviving opportunities.

## Setup

You need:

- A YouTube Data API v3 key with the API enabled in Google Cloud.
- An API key for one of the LLM providers already supported by the app.

Both keys are stored in browser local storage and sent only to this app's API
route when a research run starts.

## Evidence Standard

Every ranked opportunity contains:

- A target viewer and recurring unmet need
- A differentiated channel promise
- References to collected YouTube videos
- Demand, supply-gap, monetization, repeatability, geography, creator-fit, and
  evidence-quality hypotheses
- An auditor verdict and unsupported-claim list
- Test-video concepts and a falsification test

The radar does not claim to prove search volume, CPM, sponsor demand, affiliate
economics, or product-market fit. Those require additional data sources and
published content experiments.

## Quota

YouTube search requests are the main quota expense. A default five-query run
uses about 500 units for search, while video, channel, and comment metadata
requests are comparatively inexpensive.
