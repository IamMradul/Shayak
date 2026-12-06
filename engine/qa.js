/**
 * @fileoverview Grounded Q&A helper that answers questions using only schemes.json data.
 */

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'am',
  'for',
  'to',
  'of',
  'in',
  'on',
  'what',
  'which',
  'who',
  'how',
  'can',
  'i',
  'my',
  'me',
  'do',
  'does',
  'about',
  'scheme',
  'schemes',
  'yojana',
  'get',
  'apply',
  'documents',
  'required',
  'eligibility',
]);

/**
 * Extracts normalized search keywords from a user question.
 * @param {string} question
 * @returns {string[]}
 */
export function extractKeywords(question) {
  if (typeof question !== 'string') {
    return [];
  }
  return question
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

/**
 * Scores how well a scheme matches a list of keywords.
 * @param {Record<string, any>} scheme
 * @param {string[]} keywords
 * @returns {number}
 */
function scoreScheme(scheme, keywords) {
  const haystack = [
    scheme.id,
    scheme.name,
    scheme.category,
    scheme.scope,
    scheme.state,
    scheme.benefit,
    ...(scheme.required_documents || []),
    ...(scheme.application_steps || []),
  ]
    .join(' ')
    .toLowerCase();

  let score = 0;
  for (const kw of keywords) {
    if (scheme.id.toLowerCase().includes(kw) || scheme.name.toLowerCase().includes(kw)) {
      score += 4;
    } else if (haystack.includes(kw)) {
      score += 1;
    }
  }
  return score;
}

/**
 * Answers a question strictly from the provided schemes array.
 * @param {string} question
 * @param {Array<Record<string, any>>} schemes
 * @returns {{ answer: string, matchedSchemes: Array<{ id: string, name: string, official_url: string }> }}
 */
export function answerQuestionFromSchemes(question, schemes) {
  const keywords = extractKeywords(question);
  if (keywords.length === 0) {
    return {
      answer:
        'Please ask about a specific scheme name, benefit, document, or category (for example: pension, scholarship, Punjab, farmer, or Aadhaar).',
      matchedSchemes: [],
    };
  }

  const ranked = schemes
    .map((scheme) => ({ scheme, score: scoreScheme(scheme, keywords) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (ranked.length === 0) {
    return {
      answer:
        'I could not find an answer in the verified schemes dataset. Please try another keyword or check the official portals listed in the results.',
      matchedSchemes: [],
    };
  }

  const wantsDocs = /document|paper|card|proof|certificate/i.test(question);
  const wantsSteps = /apply|step|register|portal|where|how/i.test(question);

  const lines = ranked.map(({ scheme }) => {
    if (wantsDocs) {
      return `${scheme.name}: Required documents include ${scheme.required_documents.join(', ')}.`;
    }
    if (wantsSteps) {
      return `${scheme.name}: ${scheme.application_steps.join(' ')}`;
    }
    return `${scheme.name} (${scheme.scope === 'state' ? scheme.state : 'Central'}): ${scheme.benefit}`;
  });

  return {
    answer: lines.join(' '),
    matchedSchemes: ranked.map(({ scheme }) => ({
      id: scheme.id,
      name: scheme.name,
      official_url: scheme.official_url,
    })),
  };
}
