/**
 * A stand-in for the Claude Messages API, for tests and offline demos only.
 * It returns fixed, obviously fake content shaped to each feature's schema.
 * Run `npm run fake-ai`, then start the app with
 * ANTHROPIC_BASE_URL=http://127.0.0.1:4010 and ANTHROPIC_API_KEY=fake.
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const field = (text, name) => text.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1] ?? '';

function reply(properties, prompt, mode) {
  const objective = field(prompt, 'Objective');
  const name = field(prompt, 'Name') || prompt.match(/PARTICIPANTS\n\n(?:Name: )?([^\n,]+)/)?.[1] || '';
  const suggested = (text) => ({ text: `[fake] ${text}`, basis: 'suggested', evidence: '' });

  if (properties.purpose) {
    const history = prompt.match(/Previous meeting "[^"]+" on [\d-]+\n([^\n]+)/)?.[1];
    return {
      purpose: { text: `  [fake] ${objective || 'Discuss the topic'}\nand more  `, basis: 'provided', evidence: objective },
      background: [{ text: '[fake] An unsupported claim', basis: 'provided', evidence: 'this quote is not in the records' }],
      // A model that dresses up today's objective as something that was said before.
      previousDiscussions: mode === 'misattributed'
        ? [{ text: '[fake] Last time you promised this', basis: 'provided', evidence: objective }]
        : history ? [{ text: `[fake] ${history}`, basis: 'provided', evidence: history }] : [suggested('Invented history')],
      talkingPoints: [suggested('Review progress')],
      questions: [suggested('What is blocking us?')],
      challenges: [suggested('Limited time')],
      desiredOutcomes: [suggested('A clear decision')],
      nextSteps: [suggested('Confirm owners')],
    };
  }
  if (properties.quotes) {
    const note = prompt.split("THIS MEETING'S NOTES\n")[1]?.split('\n')[0] ?? '';
    return { answer: `[fake] ${note || 'The records do not say.'}`, quotes: [note, 'something never written down'] };
  }
  if (properties.topics) {
    const background = field(prompt, 'Background');
    return {
      summary: [
        { text: `[fake] ${background}`, evidence: background },
        { text: '[fake] Made-up fact', evidence: 'not in the records at all' },
      ],
      topics: [{ topic: '[fake] Current priorities', reason: 'Relevant to their role.' }],
    };
  }
  if (properties.items) {
    return {
      items: [
        { title: '[fake] Welcome', description: 'Set the goal.', durationMinutes: 5, owner: name },
        { title: '[fake] Discussion', description: 'Work through the options.', durationMinutes: 40, owner: 'Nobody Real' },
        { title: '[fake] Wrap up', description: 'Agree actions.', durationMinutes: 5, owner: '' },
      ],
    };
  }
  if (properties.actionItems) {
    const source = prompt.split('NOTES\n\n')[1]?.split('\n')[0] ?? '';
    return {
      summary: '[fake] The team met and agreed a next step.',
      decisions: [{ text: '[fake] Proceed with the plan', evidence: source }],
      actionItems: [
        { description: '[fake] Send the revised proposal', assigneeName: name.split(' ')[0], dueDate: '2030-01-15', evidence: source },
        { description: '[fake] Book the next review', assigneeName: '', dueDate: 'soon', evidence: 'never said' },
      ],
    };
  }
  return { subject: '[fake] Follow-up', body: 'Hello,\n\nThank you for your time.\n\nBest regards' };
}

export function startFakeAnthropic(port = 0) {
  const state = { requests: [], mode: 'ok' };
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      const send = (status, body) => {
        response.writeHead(status, { 'content-type': 'application/json', 'x-should-retry': 'false' });
        response.end(JSON.stringify(body));
      };
      const body = JSON.parse(raw || '{}');
      state.requests.push(body);
      if (typeof state.mode === 'number') {
        return send(state.mode, { type: 'error', error: { type: 'error', message: 'fake failure' } });
      }
      const schema = body.output_config?.format?.schema ?? {};
      const content = state.mode === 'garbage' ? 'not json' : state.mode === 'truncated' ? '{"purpose":' : JSON.stringify(reply(schema.properties ?? {}, body.messages?.[0]?.content ?? '', state.mode));
      send(200, {
        id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake-model',
        content: [{ type: 'text', text: content }],
        stop_reason: { refusal: 'refusal', truncated: 'max_tokens' }[state.mode] ?? 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    });
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () =>
      resolve({ state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }),
    );
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await startFakeAnthropic(4010);
  console.log(`Fake Claude API (test data only) on ${url}`);
}
