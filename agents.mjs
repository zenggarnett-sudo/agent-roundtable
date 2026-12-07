import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const replyLimit = 16_000;

function codexStream({ child, workspace, prompt, visuals, delta, finish }) {
  const completed = [];
  const send = (method, params, id) => child.stdin.write(JSON.stringify({ method, params, id }) + '\n');
  send('initialize', { clientInfo: { name: 'agent_roundtable', title: 'Agent Roundtable', version: '1.0.0' } }, 1);
  return event => {
    if (event.id !== undefined && event.method) {
      child.stdin.write(JSON.stringify({
        id: event.id, error: { code: -32601, message: 'This chat cannot approve interactive tool requests.' },
      }) + '\n');
    } else if (event.error && event.id !== undefined) {
      finish(null, event.error.message);
    } else if (event.id === 1) {
      send('initialized');
      send('thread/start', { cwd: workspace, sandbox: 'read-only', ephemeral: true }, 2);
    } else if (event.id === 2) {
      send('turn/start', {
        threadId: event.result.thread.id,
        input: [
          { type: 'text', text: prompt, text_elements: [] },
          ...visuals.flatMap(image => [
            { type: 'text', text: image.label, text_elements: [] },
            { type: 'localImage', path: image.path },
          ]),
        ],
      }, 3);
    } else if (event.method === 'item/agentMessage/delta') {
      delta(event.params.delta, event.params.itemId);
    } else if (event.method === 'item/completed' && event.params.item.type === 'agentMessage') {
      completed.push(event.params.item.text);
    } else if (event.method === 'turn/completed') {
      const { turn } = event.params;
      if (turn.status === 'completed') finish(completed.join('\n\n'));
      else finish(null, turn.error?.message || 'Codex の回答が途中で終了しました。');
    }
  };
}

function antigravityVisualStream({ child, workspace, prompt, visuals, delta, finish }) {
  const send = packet => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...packet }) + '\n');
  const request = (id, method, params) => send({ id, method, params });
  let sessionId;
  let text = '';
  request(1, 'initialize', {
    protocolVersion: 1, clientCapabilities: {},
    clientInfo: { name: 'agent_roundtable', title: 'Agent Roundtable', version: '1.0.0' },
  });
  return event => {
    if (event.id !== undefined && event.method) {
      if (event.method === 'session/request_permission') {
        send({ id: event.id, result: { outcome: { outcome: 'cancelled' } } });
      } else {
        send({ id: event.id, error: { code: -32601, message: 'Unsupported request.' } });
      }
    } else if (event.error) {
      finish(null, event.error.message);
    } else if (event.id === 1) {
      if (!event.result.agentCapabilities?.promptCapabilities?.image) {
        return finish(null, 'このバージョンの Antigravity CLI では画像入力を利用できません。');
      }
      request(2, 'session/new', { cwd: workspace, mcpServers: [] });
    } else if (event.id === 2) {
      sessionId = event.result.sessionId;
      request(3, 'session/set_mode', { sessionId, modeId: 'plan' });
    } else if (event.id === 3) {
      request(4, 'session/prompt', {
        sessionId, prompt: [
          { type: 'text', text: prompt },
          ...visuals.flatMap(image => [
            { type: 'text', text: image.label },
            { type: 'image', mimeType: 'image/jpeg', data: image.data },
          ]),
        ],
      });
    } else if (event.id === 4) {
      if (event.result.stopReason === 'cancelled') finish(null, 'Antigravity CLI の回答を中止しました。');
      else finish(text);
    } else if (event.method === 'session/update') {
      const update = event.params.update;
      if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        text += update.content.text;
        delta(update.content.text);
      }
    }
  };
}

export const agents = {
  codex: {
    name: 'Codex',
    command: 'codex',
    args: ['app-server', '--stdio'],
    start: codexStream,
    closeOnFinish: true,
  },
  claude: {
    name: 'Claude Code',
    command: 'claude',
    args: ['-p', '--verbose', '--output-format', 'stream-json', '--include-partial-messages',
      '--tools', '', '--strict-mcp-config', '--restricted'],
    visualArgs: ['--input-format', 'stream-json'],
    start({ child, prompt, visuals, delta, finish }) {
      if (!visuals.length) child.stdin.end(prompt);
      else child.stdin.end(JSON.stringify({
        type: 'user', message: { role: 'user', content: [
          { type: 'text', text: prompt },
          ...visuals.flatMap(image => [
            { type: 'text', text: image.label },
            { type: 'image', source: { type: 'base64', data: image.data, media_type: 'image/jpeg' } },
          ]),
        ] },
      }) + '\n');
      return event => {
        if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' &&
            event.event.delta?.type === 'text_delta') {
          delta(event.event.delta.text);
        }
        if (event.type === 'result') {
          if (event.is_error) finish(null, event.result || 'Claude Code でエラーが発生しました。');
          else finish(event.result);
        }
      };
    },
  },
  gemini: {
    name: 'Antigravity CLI',
    command: join(homedir(), '.local', 'bin', 'agy'),
    args: ['--mode', 'plan', '--output-format', 'stream-json'],
    promptFlag: '-p',
    withVisuals: {
      args: ['acp', '--stdio', '--sandbox'],
      start: antigravityVisualStream,
      closeOnFinish: true,
    },
    start({ child, delta, finish }) {
      child.stdin.end();
      return event => {
        if (event.event === 'step_update' && event.step_update?.step_type === 'agent_response') {
          delta(event.step_update.text_delta);
        }
        if (event.event === 'result') {
          if (event.result.status === 'SUCCESS') finish(event.result.response);
          else finish(null, event.result.error || 'Antigravity CLI の回答が途中で終了しました。');
        }
      };
    },
    authError(stderr) {
      return /authentication required|not authenticated|please (sign|log) in/i.test(stderr)
        ? 'Antigravity CLI へのログインが必要です。ターミナルで ~/.local/bin/agy を実行してログインし、もう一度お試しください。'
        : null;
    },
  },
};

export function askAgent(agent, workspace, prompt, signal, onText, visuals = []) {
  return new Promise((resolve, reject) => {
    if (visuals.length && agent !== agents.codex) {
      visuals = visuals.map(image => ({ ...image, data: readFileSync(image.path).toString('base64') }));
    }
    const protocol = visuals.length && agent.withVisuals ? agent.withVisuals : agent;
    const args = [...protocol.args, ...(visuals.length ? protocol.visualArgs ?? [] : [])];
    if (protocol.promptFlag) args.push(protocol.promptFlag, prompt);
    const child = spawn(agent.command, args, {
      cwd: workspace, stdio: ['pipe', 'pipe', 'pipe'], detached: true,
    });
    let pending = '';
    let outputSize = 0;
    let stderr = '';
    let streamed = '';
    let lastItem;
    let reply;
    let stopReason;
    let killTimer;
    let shutdownTimer;
    function stop(reason) {
      if (stopReason) return;
      stopReason = reason;
      if (!child.pid) return;
      function signalGroup(name) {
        try { process.kill(-child.pid, name); }
        catch (error) { if (error.code !== 'ESRCH') child.kill(name); }
      }
      signalGroup('SIGTERM');
      killTimer = setTimeout(() => signalGroup('SIGKILL'), 2500);
    }
    function delta(chunk, item) {
      if (typeof chunk !== 'string' || !chunk || streamed.length >= replyLimit || stopReason) return;
      const separator = streamed && item !== undefined && lastItem !== item ? '\n\n' : '';
      lastItem = item;
      streamed = (streamed + separator + chunk).slice(0, replyLimit);
      onText(streamed);
    }
    function finish(text, error) {
      if (error) return stop(error);
      reply = text || streamed;
      if (protocol.closeOnFinish) {
        child.stdin.end();
        shutdownTimer = setTimeout(() => child.kill('SIGTERM'), 1500);
      }
    }

    const onAbort = () => stop('回答を停止しました。');
    const deadline = setTimeout(() => stop('応答を3分以上待っても回答がありませんでした。'), 180_000);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    child.stdin.on('error', () => {});
    child.on('error', error => stop(error.message));
    const consume = protocol.start({ child, workspace, prompt, visuals, delta, finish });

    function consumeLine(line) {
      if (!line.trim() || stopReason) return;
      let event;
      try { event = JSON.parse(line); }
      catch { return; }
      try { consume(event); }
      catch (error) { stop(`CLI の応答を読み取れませんでした。 ${error.message}`); }
    }
    child.stdout.setEncoding('utf8').on('data', chunk => {
      outputSize += chunk.length;
      if (outputSize > 4_000_000) return stop('CLI の出力が上限を超えました。');
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      for (const line of lines) consumeLine(line);
    });
    child.stderr.setEncoding('utf8').on('data', chunk => {
      stderr = (stderr + chunk).slice(-2400);
      const error = agent.authError?.(stderr);
      if (error) stop(error);
    });
    child.on('close', code => {
      consumeLine(pending);
      clearTimeout(deadline);
      clearTimeout(killTimer);
      clearTimeout(shutdownTimer);
      signal.removeEventListener('abort', onAbort);
      if (stopReason) return reject(new Error(stopReason));
      if (reply?.trim() && (code === 0 || protocol.closeOnFinish)) {
        return resolve(reply.trim().slice(0, replyLimit));
      }
      reject(new Error(code === 0 ? 'CLI から回答が返りませんでした。' : stderr.trim() || `CLI が終了コード ${code} で終了しました。`));
    });
  });
}
