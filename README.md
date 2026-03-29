# Ole scraping workflow

This workspace now includes an automated scraper for https://www.ole.com.ar/.

## What it does

- Extracts headlines and links from Ole home page
- Saves outputs to JSON, CSV, and Markdown
- Builds a section ranking (for example: seleccion, boca-juniors, opinion)
- Supports periodic execution every X minutes
- Supports section filtering

## Commands

Run once:

```bash
npm run scrape:ole
```

Run every 15 minutes:

```bash
npm run scrape:ole:watch
```

Custom run with filters:

```bash
node scripts/scrape_ole.js --limit 30 --section seleccion,boca-juniors --output ole_secciones
```

## Output files

By default:

- ole_headlines.json
- ole_headlines.csv
- ole_headlines.md

With `--output my_file`, files become:

- my_file.json
- my_file.csv
- my_file.md
