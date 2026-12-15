/* Simple keyword rules used by the collector. No AI involved.
   Each rule is a list of words or phrases; edit them freely. */

'use strict';

const CATEGORIES = ['News', 'Models', 'Tips', 'Tools', 'Memes', 'How people use it'];

const SOURCE_TYPES = [
  'official announcement',
  'independent test',
  'community reaction',
  'unverified claim',
];

// Is this item about AI at all? Used for general sources such as Hacker News.
const AI_WORDS = [
  'ai', 'a.i.', 'artificial intelligence', 'agi', 'llm', 'llms', 'gpt', 'chatgpt', 'openai',
  'anthropic', 'claude', 'gemini', 'llama', 'mistral', 'deepseek', 'qwen', 'grok', 'copilot',
  'cursor', 'ai agent', 'ai agents', 'agentic', 'machine learning', 'deep learning', 'ml',
  'neural', 'neural network', 'transformer', 'diffusion', 'stable diffusion', 'midjourney',
  'hugging face', 'huggingface', 'rag', 'embedding', 'embeddings', 'fine-tune', 'fine-tuning',
  'fine-tuned', 'prompt', 'prompts', 'prompting', 'chatbot', 'chatbots', 'language model',
  'language models', 'inference', 'mcp', 'vibe coding', 'ollama', 'llama.cpp', 'vllm',
  'open weights', 'open-weights', 'open-weight', 'coding model', 'coding agent', 'coding agents', 'text-to-speech', 'speech-to-text', 'computer vision', 'reinforcement learning',
];

// Category rules, checked in this order. The first match wins.
const CATEGORY_RULES = [
  ['How people use it', [
    'i built', 'i made', 'we built', 'i created', 'show hn', 'my workflow', 'my setup',
    'how i use', 'how we use', 'how i', 'case study', 'built with', 'in production',
    'i replaced', 'i automated', 'side project', 'my experience', 'lessons from',
  ]],
  ['Models', [
    'gpt-', 'claude', 'gemini', 'llama', 'mistral', 'deepseek', 'qwen', 'grok', 'phi-',
    'gemma', 'new model', 'model release', 'open weights', 'open-weight', 'open-weights',
    'weights', 'checkpoint', 'benchmark', 'parameters', 'mixture of experts', 'moe',
    'multimodal', 'reasoning model', 'frontier model',
  ]],
  ['Tips', [
    'how to', 'guide', 'tutorial', 'tips', 'tip:', 'best practices', 'prompting', 'prompt engineering',
    'explained', 'cheat sheet', 'cheatsheet', 'step by step', 'step-by-step', 'beginner',
    'introduction to', 'learn', 'mistakes', 'tricks',
  ]],
  ['Tools', [
    'tool', 'tools', 'library', 'framework', 'sdk', 'cli', 'extension', 'plugin', 'open source',
    'open-source', 'released', 'launches', 'app', 'api', 'ide', 'editor', 'github',
  ]],
];

// Source-type rules (for the future Hype meter).
const UNVERIFIED_WORDS = [
  'rumor', 'rumour', 'rumors', 'rumours', 'leak', 'leaked', 'leaks', 'reportedly', 'allegedly',
  'unconfirmed', 'sources say', 'according to sources', 'insider', 'spotted', 'speculation',
];
const TEST_WORDS = [
  'benchmark', 'benchmarks', 'benchmarked', 'tested', 'i tested', 'we tested', 'i tried',
  'hands-on', 'hands on', 'review', 'evaluated', 'evaluation', 'compared', 'comparison',
  'head-to-head', 'vs', 'versus', 'measured', 'results',
];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Builds a case-insensitive "whole word or phrase" matcher.
function matcher(words) {
  const sorted = [...words].sort((a, b) => b.length - a.length).map(escapeRegex);
  return new RegExp(`(?<![\\w])(?:${sorted.join('|')})(?![\\w])`, 'i');
}

const aiRegex = matcher(AI_WORDS);
const categoryRegexes = CATEGORY_RULES.map(([name, words]) => [name, matcher(words)]);
const unverifiedRegex = matcher(UNVERIFIED_WORDS);
const testRegex = matcher(TEST_WORDS);

function isAboutAI(text) {
  return aiRegex.test(text);
}

/* sourceCategories: categories the sources suggest (e.g. Memes from a humour forum).
   Order of decisions:
   1. A source that says Memes or How people use it always wins.
   2. Keyword rules on the title.
   3. The source's suggestion (e.g. Tools for GitHub projects).
   4. Keyword rules on the summary.
   5. News. */
function pickCategory(title, summary, sourceCategories = []) {
  for (const strong of ['Memes', 'How people use it']) {
    if (sourceCategories.includes(strong)) return strong;
  }
  for (const [name, re] of categoryRegexes) {
    if (re.test(title || '')) return name;
  }
  if (sourceCategories[0]) return sourceCategories[0];
  for (const [name, re] of categoryRegexes) {
    if (re.test(summary || '')) return name;
  }
  return 'News';
}

/* sourceTypes: the labels each source suggests ("official announcement" for lab blogs).
   An official source always wins. Otherwise rumour words, then testing words,
   decide; anything left is a community reaction. */
function pickSourceType(title, summary, sourceTypes = []) {
  if (sourceTypes.includes('official announcement')) return 'official announcement';
  const text = `${title} ${summary || ''}`;
  if (unverifiedRegex.test(text)) return 'unverified claim';
  if (testRegex.test(title || '') || sourceTypes.includes('independent test')) return 'independent test';
  return 'community reaction';
}

module.exports = { CATEGORIES, SOURCE_TYPES, isAboutAI, pickCategory, pickSourceType };
