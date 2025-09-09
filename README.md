Template‑to‑Notion Script
========================

Overview
--------

This project converts a hand‑drawn sketch into a fully‑formatted Notion page. It leverages OpenAI’s vision‑capable GPT model (invoked with model gpt-4.1) to describe the page layout in JSON, then uses the Notion SDK to build the real page

Dependencies
------------

- Node.js 18+ (ES modules syntax)
- openai 4.x
- @notionhq/client 2.x
- dotenv for local setup keys

Configuration Setup (.env)
-------------------------

- OPENAI_API_KEY=sk‑...
- NOTION_KEY=secret_...
- NOTION_PARENT=<target_page_id>
  - The NOTION_PARENT value is the Page ID where new pages will be created.

Script Flow
------------

1. **Imports and environment**
   - Loads environment variables (`dotenv/config`)
   - Creates `OpenAI` and `Notion` client instances

2. **analyzeTemplateSketch(imagePath)**
   - Validates the image path, checks that the file size is less than 20 MB, and extension
   - Reads the file as base‑64 and sends it to `openai.chat.completions`
   - The prompt forces the model to return a strict JSON layout describing headers, lists, columns, background colours, checkboxes, emojis
   - The raw JSON string is returned for further processing

3. **salvageJsonFromString(str)**
   - GPT output can contain stray characters or code fences
   - Strips fences, removes text before the first “{” and after the last “}”
   - Attempts up to 10 parses, cleaning common JSON errors such as extra commas, missing quotes, and stray new lines between attempts

4. **convertSectionToBlock(section)**
   - Maps the custom “section” schema to actual Notion block types:
      header to heading_1
      text to paragraph
      bulleted_list to bulleted_list_item
      numbered_list to numbered_list_item
      checkbox to to_do
      column_list to column_list with nested columns
   - Adds background colors using Notion’s “_background” tokens
   - May return a single block or an array

5. **createNotionPage(analysis)**
   - Parses the JSON with salvageJsonFromString
   - Builds the page title, preserving any emojis found
   - Converts each section to blocks via convertSectionToBlock
   - Filters out blocks that fail validation (missing required fields)
   - Calls `notion.pages.create` with the assembled structure
   - Prints the resulting page URL

6. **Main immediately‑invoked async function**
   - Picks `./image.jpg` as an image input
   - Runs analyzeTemplateSketch → saves output to template-analysis.json
   - Calls createNotionPage to push the page to Notion

Running the Script
------------------

- run `node main.js` with the desired ./image.jpg loaded

- If everything is configured, you should see:

      Page created successfully!
      Page URL: https://www.notion.so/...

Troubleshooting
---------------

- Image file is too large, you need to resize the image below 20 MB

- For unsupported image format, ensure you use jpg or png for the input image

- With invalid JSON format in analysis, try to simplify the sketch or tweak the prompt depending on the problem

- For OpenAI 429 errors you are rate‑limited or the service is down

Model notes
-----------

- The script uses model id `gpt-4.1`. This currently points to GPT‑4o which accepts both text and images (vision)
- If your key does not have GPT‑4o access, swap the model name for one that is enabled, such as `gpt-4o-mini` or `gpt-4-turbo`.
