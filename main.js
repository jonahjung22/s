import 'dotenv/config';
import OpenAI from 'openai';
import fs from 'fs';
import path from 'path';
import { Client } from '@notionhq/client';

// Initiates API key and connects to Notion Client
const apiKey = process.env.OPENAI_API_KEY;
const notion = new Client({
    auth: process.env.NOTION_KEY,
});

// Analyzes the input image and converts it into a structured JSON format
async function analyzeTemplateSketch(imagePath) {
    // Validates if the file exists and that its size is less than 20MB
    if (!fs.existsSync(imagePath)) {
        throw new Error(`Image file not found at path: ${imagePath}`);
    }

    const stats = fs.statSync(imagePath);
    const fileSizeInMB = stats.size / (1024 * 1024);
    if (fileSizeInMB > 20) {
        throw new Error(`Image file is too large (${fileSizeInMB.toFixed(2)}MB). Maximum size is 20MB.`);
    }

    // Connects to OpenAI API
    const openai = new OpenAI({
        apiKey: apiKey,
    });
    
    try {
        // Reads the image file and convert to base64
        const imageBuffer = fs.readFileSync(imagePath);
        const base64Image = imageBuffer.toString('base64');
        
        // Determines image file type
        const imageType = path.extname(imagePath).toLowerCase().slice(1);
        if (!['jpg', 'jpeg', 'png'].includes(imageType)) {
            throw new Error('Unsupported image format. Please use JPG or PNG.');
        }

        // Created this prompt for the OpenAI API to analyze the image and convert it to a structured JSON format with all the necessary page components
        const prompt = `Analyze this template sketch and extract the following information in JSON format:
        1. Layout structure (headers, sections, columns)
        2. Content types (text, lists, checkboxes, etc.)
        3. Specific features (emojis, icons, formatting)
        4. Any special formatting or styling, including colors for text and backgrounds
        Format the response as a structured JSON object that can be used to recreate this template in Notion.
        The JSON should follow this structure:
        {
            "title": {
                "text": "Template Title",
                "children": [
                    {
                        "type": "emoji",
                        "content": { "text": "emoji_here" }
                    }
                ]
            },
            "sections": [
                {
                    "type": "section_type",
                    "content": {
                        "text": "content text",
                        "style": "style if any",
                        "color": "color if any",
                        "background_color": "background color if any",
                        "children": [] // for nested content
                    }
                },
                {
                    "type": "column_list",
                    "content": {
                        "children": [
                            {
                                "type": "column",
                                "content": {
                                    "children": [
                                        {
                                            "type": "header",
                                            "content": {
                                                "text": "Column 1 Header",
                                                "background_color": "blue"
                                            }
                                        },
                                        {
                                            "type": "text",
                                            "content": {
                                                "text": "Column 1 content"
                                            }
                                        }
                                    ]
                                }
                            },
                            {
                                "type": "column",
                                "content": {
                                    "children": [
                                        {
                                            "type": "header",
                                            "content": {
                                                "text": "Column 2 Header",
                                                "background_color": "green"
                                            }
                                        },
                                        {
                                            "type": "text",
                                            "content": {
                                                "text": "Column 2 content"
                                            }
                                        }
                                    ]
                                }
                            }
                        ]
                    }
                }
            ]
        }
        IMPORTANT:
        - Only use these section types: header, text, bulleted_list, numbered_list, checkbox, emoji, icon, section, column_list, column
        - Ensure that arrays do not end with a trailing comma
        - If a section has a background color, it MUST be included in the output as "background_color"
        - Background colors should be specified as one of: "default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"
        - If a list is numbered, it is output as a numbered list
        - If a list is bulleted, it is output as a bulleted list
        - Do not include any comments, explanations, or markdown code blocks
        - Ensure all arrays and objects are properly closed with ] or }
        - Capture the entire image and ensure the JSON output is complete and valid
        - If the title contains emojis, they MUST be included in the title's children array as emoji objects
        - For columns, use column_list as the container and column for each individual column
        - Column headers can use background colors just like regular headers`;

        console.log('Sending request to OpenAI...');
        const response = await openai.chat.completions.create({
            model: "gpt-4.1",
            messages: [
                {
                    role: "system",
                    content: "You are a template analyzer that converts visual templates into structured JSON format for Notion pages. Your response must be a valid JSON object with no additional text, comments, or markdown formatting. Do not include any text before or after the JSON object. Do not use markdown code blocks."
                },
                {
                    role: "user",
                    content: [
                        { type: "text", text: prompt },
                        {
                            type: "image_url",
                            image_url: {
                                url: `data:image/${imageType};base64,${base64Image}`
                            }
                        }
                    ]
                }
            ],
            max_tokens: 1000,
            response_format: { type: "json_object" }
        });

        // Log the raw JSON output for debugging
        console.log('Raw JSON output from model:');
        const content = response.choices[0].message.content;
        console.log('Content type:', typeof content);
        console.log('Content:', content);
        
        // Validate the response is complete
        if (!content.includes('}')) {
            throw new Error('Incomplete JSON response from model');
        }

        return content;
    } catch (error) {
        console.error('Error analyzing template:', error);
        throw error;
    }
}

// Utility to deeply flatten arrays of blocks
function flattenBlocks(blocks) {
    if (!blocks) {
        console.warn('flattenBlocks received null or undefined blocks');
        return [];
    }
    if (!Array.isArray(blocks)) {
        console.warn('flattenBlocks received non-array input:', blocks);
        return [blocks].filter(Boolean);
    }
    const flat = [];
    for (const block of blocks) {
        if (Array.isArray(block)) {
            flat.push(...flattenBlocks(block));
        } else if (block) {
            flat.push(block);
        }
    }
    return flat;
}

// Utility to salvage the largest valid JSON object from a possibly truncated or repeated model output
function salvageJsonFromString(str) {
    console.log('Attempting to parse JSON from string of length:', str.length);
    console.log('Raw input:', str);
    
    // First, try to find the JSON object boundaries
    let jsonStr = str;
    
    // Remove any markdown code block markers and surrounding text
    jsonStr = jsonStr.replace(/```json\n?|\n?```/g, '');
    jsonStr = jsonStr.replace(/^[^{]*/, ''); // Removes everything before first {
    jsonStr = jsonStr.replace(/[^}]*$/, ''); // Removes everything after last }
    
    console.log('After removing markdown and surrounding text:', jsonStr);
    
    // Remove everything after a repeated marker if present
    const markerIdx = jsonStr.indexOf('Template Analysis:');
    if (markerIdx !== -1) {
        console.log('Found repeated marker, truncating response');
        jsonStr = jsonStr.slice(0, markerIdx);
        console.log('After truncating:', jsonStr);
    }

    // Find the first '{' and the last '}'
    const firstBrace = jsonStr.indexOf('{');
    const lastBrace = jsonStr.lastIndexOf('}');
    
    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
        console.error('Invalid JSON structure - missing braces');
        console.error('First brace position:', firstBrace);
        console.error('Last brace position:', lastBrace);
        throw new Error('No valid JSON braces found in the response');
    }

    jsonStr = jsonStr.slice(firstBrace, lastBrace + 1);
    console.log('Extracted JSON string:', jsonStr);
    
    // Try to parse, with multiple attempts to fix common issues
    let attempts = 0;
    const maxAttempts = 10;
    
    while (jsonStr.length > 2 && attempts < maxAttempts) {
        try {
            // Try to parse the JSON
            const parsed = JSON.parse(jsonStr);
            console.log('Successfully parsed JSON after', attempts, 'attempts');
            return parsed;
        } catch (e) {
            attempts++;
            console.log(`Parse attempt ${attempts} failed:`, e.message);
            console.log('Current JSON string:', jsonStr);
            
            // Cleaning any syntax errors and common JSON issues
            jsonStr = jsonStr
                .replace(/,\s*([}\]])/g, '$1')
                .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)(\s*:)/g, '$1"$2"$3')
                .replace(/'/g, '"')
                .replace(/[\x00-\x1F\x7F-\x9F]/g, '')
                .replace(/,+/g, ',')
                .replace(/`/g, '')
                .replace(/\n/g, ' ')
                .trim();
            console.log('After fixes:', jsonStr);
        }
    }
    console.error('Failed to parse JSON after', attempts, 'attempts');
    console.error('Final JSON string:', jsonStr);
    throw new Error('Could not salvage valid JSON from the response');
}

// Update validateContent to remove style property completely
function validateContent(content) {
    if (!content) {
        return { text: '', children: [] };
    }

    // Handle direct text content
    if (typeof content === 'string') {
        return { text: content, children: [] };
    }

    return {
        text: content.text || '',
        color: content.color || 'default',
        background_color: content.background_color || 'default',
        children: Array.isArray(content.children) ? content.children : [],
        checked: content.checked || false
    };
}

function validateSection(section) {
    console.log('Validating section:', JSON.stringify(section, null, 2));
    
    if (!section) {
        console.log('Section is null or undefined');
        return null;
    }
    if (!section.type) {
        console.warn('Section missing type:', section);
        return null;
    }

    const validated = {
        type: section.type,
        content: validateContent(section.content)
    };

    console.log('Validated section:', JSON.stringify(validated, null, 2));
    return validated;
}

// Adds a block validation helper
function validateBlock(block) {
    if (!block) {
        console.warn('Block is null or undefined');
        return false;
    }
    if (!block.object || !block.type) {
        console.warn('Block missing required properties:', block);
        return false;
    }

    // Validates based on block type
    switch (block.type) {
        case 'heading_1':
            return Array.isArray(block.heading_1?.rich_text) && block.heading_1.rich_text.length > 0;
        case 'heading_2':
            return Array.isArray(block.heading_2?.rich_text) && block.heading_2.rich_text.length > 0;
        case 'paragraph':
            return Array.isArray(block.paragraph?.rich_text) && block.paragraph.rich_text.length > 0;
        case 'bulleted_list_item':
            return Array.isArray(block.bulleted_list_item?.rich_text) && block.bulleted_list_item.rich_text.length > 0;
        case 'numbered_list_item':
            return Array.isArray(block.numbered_list_item?.rich_text) && block.numbered_list_item.rich_text.length > 0;
        case 'to_do':
            return Array.isArray(block.to_do?.rich_text) && block.to_do.rich_text.length > 0;
        case 'column_list':
            return Array.isArray(block.column_list?.children) && block.column_list.children.length > 0;
        case 'column':
            return Array.isArray(block.column?.children);
        default:
            console.warn(`Unknown block type: ${block.type}`);
            return false;
    }
}

// Helper to extract the first emoji from a string
function extractFirstEmoji(str) {
    if (!str) return null;
    const match = str.match(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu);
    return match ? match[0] : null;
}

// Helper to remove all emojis from a string
function removeEmojis(str) {
    if (!str) return '';
    return str.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '').trim();
}

// Updates createNotionPage to handle emojis in the title
async function createNotionPage(analysis) {
    try {
        let data;
        try {
            console.log('Raw analysis:', analysis);
            data = salvageJsonFromString(analysis);
            console.log('Parsed data:', JSON.stringify(data, null, 2));
        } catch (parseError) {
            console.error('Error salvaging analysis JSON:', parseError);
            throw new Error('Invalid JSON format in analysis');
        }

        // Validates the data structure
        if (!data || typeof data !== 'object') {
            console.error('Invalid data structure:', data);
            throw new Error('Invalid JSON structure: root must be an object');
        }

        // Processes title and its emojis
        console.log('Title data:', data.title);
        let titleContent;
        if (typeof data.title === 'string') {
            titleContent = { text: data.title, children: [] };
        } else if (data.title && typeof data.title === 'object') {
            titleContent = validateContent(data.title);
        } else {
            titleContent = { text: "Template Page", children: [] };
        }
        console.log('Processed title content:', titleContent);

        const titleRichText = [];
        
        // Adds title text
        if (titleContent.text) {
            titleRichText.push({
                type: 'text',
                text: { content: titleContent.text },
                annotations: {
                    color: 'default'
                }
            });
        }

        // Adds title emojis
        if (Array.isArray(titleContent.children)) {
            console.log('Title children:', titleContent.children);
            const emojiTexts = titleContent.children
                .filter(child => child.type === 'emoji' || child.type === 'icon')
                .map(child => {
                    console.log('Processing emoji child:', child);
                    return child.content?.text || child.text || '';
                })
                .filter(Boolean);
            
            console.log('Extracted emoji texts:', emojiTexts);
            
            if (emojiTexts.length > 0) {
                // Adds a space before emojis if there's text
                if (titleContent.text) {
                    titleRichText.push({
                        type: 'text',
                        text: { content: ' ' },
                        annotations: {
                            color: 'default'
                        }
                    });
                }
                titleRichText.push({
                    type: 'text',
                    text: { content: emojiTexts.join('') },
                    annotations: {
                        color: 'default'
                    }
                });
            }
        }

        console.log('Final title rich text:', titleRichText);

        // Ensures sections is always an array
        const sections = Array.isArray(data.sections) ? data.sections : [];
        console.log('Processing sections:', sections.length);
        
        // Creates the page structure
        const pageStructure = {
            parent: {
                type: 'page_id',
                page_id: process.env.NOTION_PARENT
            },
            properties: {
                title: {
                    title: titleRichText
                }
            },
            // Initializes with empty array
            children: []
        };

        // Converts each section to Notion blocks and flattens them
        let allBlocks = [];
        
        // Processes all sections with validation, skipping the first header if it matches the title
        let isFirstHeader = true;
        for (const section of sections) {
            console.log('Processing section:', JSON.stringify(section, null, 2));
            
            // Skips the first header if it matches the page title
            if (isFirstHeader && section.type === 'header' && 
                section.content?.text === titleContent.text) {
                isFirstHeader = false;
                continue;
            }
            
            const validatedSection = validateSection(section);
            if (validatedSection) {
                const block = convertSectionToBlock(validatedSection);
                if (block) {
                    console.log('Created block:', JSON.stringify(block, null, 2));
                    if (Array.isArray(block)) {
                        allBlocks.push(...block);
                    } else {
                        allBlocks.push(block);
                    }
                }
            }
            isFirstHeader = false;
        }

        // Always sets children, even if empty
        pageStructure.children = flattenBlocks(allBlocks);
        console.log('Final blocks before validation:', JSON.stringify(pageStructure.children, null, 2));

        // Validates the final structure before sending to Notion
        if (!pageStructure.parent?.page_id) {
            console.error('Missing Notion parent page ID');
            throw new Error('Missing Notion parent page ID');
        }

        // Validates each block has required properties
        pageStructure.children = pageStructure.children.filter((block, index) => {
            const isValid = validateBlock(block);
            if (!isValid) {
                console.error(`Invalid block at index ${index}:`, block);
            }
            return isValid;
        });

        if (pageStructure.children.length === 0) {
            console.warn('No valid blocks found after validation');
            // Adds a default paragraph if no valid blocks
            pageStructure.children.push({
                object: 'block',
                type: 'paragraph',
                paragraph: {
                    rich_text: [{
                        type: 'text',
                        text: { content: 'No valid content found' }
                    }]
                }
            });
        }

        // Ensure each block has the required object property and remove any undefined values
        pageStructure.children = pageStructure.children.map(block => {
            const cleanBlock = {
                object: 'block',
                type: block.type
            };
            
            // Adds the type-specific content
            if (block[block.type]) {
                cleanBlock[block.type] = block[block.type];
            }
            
            console.log('Cleaned block:', JSON.stringify(cleanBlock, null, 2));
            return cleanBlock;
        });

        console.log('Final page structure:', JSON.stringify(pageStructure, null, 2));
        
        const response = await notion.pages.create(pageStructure);
        console.log('Page created successfully!');
        console.log('Page URL:', response.url);

        return response;
    } catch (error) {
        console.error('Error creating Notion page:', error);
        if (error.response) {
            console.error('API Response:', error.response.data);
        }
        throw error;
    }
}

// Updates createRichText to remove styling features
function createRichText(content) {
    const validated = validateContent(content);
    const richText = [];

    // Add text if it exists
    if (validated.text) {
        richText.push({
            type: 'text',
            text: { content: validated.text },
            annotations: {
                color: validated.color || 'default'
            }
        });
    }

    // Add any emojis from children
    if (Array.isArray(validated.children)) {
        const emojiTexts = validated.children
            .filter(child => child.type === 'emoji' || child.type === 'icon')
            .map(child => child.content?.text || child.text || '')
            .filter(Boolean);
        
        if (emojiTexts.length > 0) {
            // Add a space before emojis if there's text
            if (validated.text) {
                richText.push({
                    type: 'text',
                    text: { content: ' ' },
                    annotations: {
                        color: 'default'
                    }
                });
            }
            richText.push({
                type: 'text',
                text: { content: emojiTexts.join('') },
                annotations: {
                    color: 'default'
                }
            });
        }
    }

    return richText;
}

// Utility to remove emojis and trim whitespace
function normalizeText(str) {
    if (!str) return '';
    // Remove emojis and trim
    return str.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '').replace(/\s+/g, ' ').trim();
}

// Update normalizeSectionType to include column types
function normalizeSectionType(type) {
    if (!type) {
        console.warn('Received undefined or null section type');
        return '';
    }
    const map = {
        'header': 'header',
        'heading_1': 'header',
        'header_section': 'header',
        'heading': 'header',
        'title': 'header',
        'text': 'text',
        'text_section': 'text',
        'bulleted_list': 'bulleted_list',
        'list_item': 'bulleted_list',
        'numbered_list': 'numbered_list',
        'checkbox': 'checkbox',
        'checkbox_item': 'checkbox',
        'emoji': 'emoji',
        'icon': 'icon',
        'section': 'section',
        'column_list': 'column_list',
        'column': 'column'
    };
    const normalized = map[type] || type;
    if (normalized === type && !map[type]) {
        console.warn(`Unknown section type: ${type}`);
    }
    return normalized;
}

// Updates mapBackgroundColor to use the correct Notion color tokens
function mapBackgroundColor(color) {
    if (!color) return 'default';
    const colorMap = {
        'default': 'default',
        'gray': 'gray_background',
        'brown': 'brown_background',
        'orange': 'orange_background',
        'yellow': 'yellow_background',
        'green': 'green_background',
        'blue': 'blue_background',
        'purple': 'purple_background',
        'pink': 'pink_background',
        'red': 'red_background'
    };
    const mappedColor = colorMap[color.toLowerCase()] || 'default';
    console.log('Mapping background color:', { original: color, mapped: mappedColor });
    return mappedColor;
}

// Updates processChildren to remove styling features
function processChildren(children) {
    if (!Array.isArray(children)) return [];
    
    return children.map(child => {
        if (!child || !child.type) return null;
        
        if (child.type === 'emoji' || child.type === 'icon') {
            const emojiText = child.content?.text || child.text || '';
            return {
                type: 'text',
                text: { content: emojiText },
                annotations: {
                    color: 'default'
                }
            };
        }
        if (child.type === 'text') {
            const validated = validateContent(child.content || child);
            return {
                type: 'text',
                text: { content: validated.text },
                annotations: {
                    color: validated.color || 'default'
                }
            };
        }
        return null;
    }).filter(Boolean);
}

// Updates renderList to use correct color property
function renderList(items, listType, backgroundColor) {
    const typeKey = listType === 'bulleted_list'
        ? 'bulleted_list_item'
        : 'numbered_list_item';

    return items.flatMap(item => {
        let text, emojis = [];

        // Support both simple strings and `{ text, children }` objects
        if (typeof item === 'string') {
            text = item;
        } else if (item && typeof item === 'object') {
            const content = validateContent(item.content || item);
            text = content.text;
            
            // Process children for emojis only
            if (Array.isArray(content.children)) {
                content.children.forEach(child => {
                    if (child.type === 'emoji' || child.type === 'icon') {
                        emojis.push(child.content?.text || child.text || '');
                    }
                });
            }
        } else {
            return [];
        }

        // Build the block for this item
        const richText = [];
        
        // Add text if it exists
        if (text) {
            richText.push({
                type: 'text',
                text: { content: text },
                annotations: {
                    color: 'default'
                }
            });
        }

        // Add emojis if they exist
        if (emojis.length > 0) {
            // Add a space before emojis if there's text
            if (text) {
                richText.push({
                    type: 'text',
                    text: { content: ' ' },
                    annotations: {
                        color: 'default'
                    }
                });
            }
            richText.push({
                type: 'text',
                text: { content: emojis.join('') },
                annotations: {
                    color: 'default'
                }
            });
        }

        return {
            object: 'block',
            type: typeKey,
            [typeKey]: {
                rich_text: richText,
                color: backgroundColor
            }
        };
    });
}

// Update convertSectionToBlock to include background colors
function convertSectionToBlock(section) {
    if (!section || !section.type) {
        console.warn('Invalid section:', section);
        return null;
    }

    const validatedContent = validateContent(section.content);
    const type = normalizeSectionType(section.type);
    
    try {
        const richText = createRichText(validatedContent);
        const children = processChildren(validatedContent.children);
        // Get background color for blocks
        const backgroundColor = mapBackgroundColor(validatedContent.background_color);
        console.log('Block background color:', backgroundColor);

        // Create base block
        const createBlock = (type, content) => {
            // Ensure rich_text is always an array
            if (!Array.isArray(content.rich_text)) {
                content.rich_text = [];
            }
            // If no rich text, add a default empty text
            if (content.rich_text.length === 0) {
                content.rich_text.push({
                    type: 'text',
                    text: { content: '' },
                    annotations: {
                        color: 'default'
                    }
                });
            }
            return {
                object: 'block',
                type,
                [type]: {
                    ...content,
                    color: backgroundColor // Add background color to supported blocks
                }
            };
        };

        switch (type) {
            case 'header':
                return {
                    object: 'block',
                    type: 'heading_1',
                    heading_1: {
                        rich_text: [...richText, ...children],
                        color: backgroundColor // Add background color to heading
                    }
                };

            case 'text':
                return createBlock('paragraph', {
                    rich_text: [...richText, ...children]
                });

            case 'section':
                const blocks = [];
                if (validatedContent.text) {
                    blocks.push({
                        object: 'block',
                        type: 'heading_2',
                        heading_2: {
                            rich_text: [{
                                type: 'text',
                                text: { content: validatedContent.text },
                                annotations: {
                                    color: 'default'
                                }
                            }],
                            color: backgroundColor // Add background color to heading
                        }
                    });
                }
                if (validatedContent.children.length > 0) {
                    const childBlocks = validatedContent.children
                        .map(child => convertSectionToBlock(child))
                        .filter(Boolean);
                    blocks.push(...childBlocks);
                }
                return blocks;

            case 'column_list':
                // Create a column list with its children as columns
                const columnBlocks = validatedContent.children.map(column => {
                    const columnChildren = column.content?.children || [];
                    const processedChildren = columnChildren
                        .map(child => convertSectionToBlock(child))
                        .filter(Boolean)
                        .flat(); // Flatten any nested arrays
                    
                    return {
                        object: 'block',
                        type: 'column',
                        column: {
                            children: processedChildren
                        }
                    };
                });

                return {
                    object: 'block',
                    type: 'column_list',
                    column_list: {
                        children: columnBlocks
                    }
                };

            case 'column':
                // Convert column children to blocks and flatten
                return validatedContent.children
                    .map(child => convertSectionToBlock(child))
                    .filter(Boolean)
                    .flat(); // Flatten any nested arrays

            case 'bulleted_list':
                return renderList(validatedContent.children || [], 'bulleted_list', backgroundColor);

            case 'numbered_list':
                return renderList(validatedContent.children || [], 'numbered_list', backgroundColor);

            case 'checkbox':
                return createBlock('to_do', {
                    rich_text: [...richText, ...children],
                    checked: validatedContent.checked || false
                });

            case 'emoji':
            case 'icon':
                return createBlock('paragraph', {
                    rich_text: [{
                        type: 'text',
                        text: { content: validatedContent.text || '' },
                        annotations: {
                            color: 'default'
                        }
                    }]
                });

            default:
                console.warn('Unknown section type:', type);
                return null;
        }
    } catch (error) {
        console.error(`Error processing section of type ${type}:`, error);
        return null;
    }
}

// Add error handling for the main execution
(async () => {
    try {
        const imagePath = './cooking-recipe.jpg';  // or .png
        console.log('Starting template analysis...');
        console.log('Image path:', path.resolve(imagePath));

        const analysis = await analyzeTemplateSketch(imagePath);
        console.log('Template Analysis:');
        console.log(analysis);
        
        // Save the analysis to a file
        fs.writeFileSync('template-analysis.json', analysis);
        console.log('Analysis saved to template-analysis.json');
        
        // Create Notion page from the analysis
        const notionResponse = await createNotionPage(analysis);
        console.log('Notion page created at:', notionResponse.url);
    } catch (error) {
        console.error('Failed to process template:', error.message);
        if (error.response) {
            console.error('API Response:', error.response.data);
        }
        process.exit(1);
    }
})();

