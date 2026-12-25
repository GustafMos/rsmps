import { useEffect, useState } from 'react';
import { DesktopClient, isDesktop, type CommandInfo, type McpInfo } from '../../../io/desktop';
import { useApp } from '../../store/context';
import { copyText } from './PhoneNetworkSection';
import { Note, NumBox, Row, Section, Switch } from './ui';

const DOCS = 'https://github.com/GustafMos/rsmps/blob/main/docs/MCP.md';

function DesktopAi() {
  const { ed } = useApp();
  const [client] = useState(() => new DesktopClient());
  const [info, setInfo] = useState<McpInfo | null>(null);
  const [err, setErr] = useState('');
  const [cmd, setCmd] = useState<CommandInfo | null>(null);
  useEffect(() => {
    let alive = true;
    // an app without the route answers with an error: no row then
    client.commandInfo().then((c) => alive && setCmd(c)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [client]);
  const setCommand = (action: 'install' | 'remove') => void client.commandSet(action).then(setCmd).catch((e: unknown) => ed.toast(e instanceof Error ? e.message : String(e), 'error'));
  useEffect(() => {
    let alive = true;
    client.mcpInfo().then((i) => alive && setInfo(i)).catch((e: unknown) => alive && setErr(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [client]);
  const run = async (f: () => Promise<McpInfo>) => {
    try {
      setErr('');
      setInfo(await f());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const on = info?.state === 'on';
  const status = err || (!info ? 'Checking…' : !info.available ? 'This version of the desktop app has no assistant connection.' : info.state === 'on' ? `On. Assistants on this computer can reach RSMPS at ${info.url}` : info.state === 'starting' ? 'Starting…' : info.state === 'error' ? info.error || 'The assistant connection could not start.' : 'Off.');
  const line = info?.url ? `claude mcp add --transport http rsmps ${info.url}` : '';
  const copy = (text: string) => void copyText(text).then((ok) => ed.toast(ok ? 'Copied.' : 'Could not copy.', ok ? 'ok' : 'error'));
  return (
    <Section title="AI assistant" intro="Lets AI assistants that run on this computer build projects, pictures and videos with RSMPS.">
      <Row label="Let AI assistants use RSMPS" hint={status}>
        <Switch label="Let AI assistants use RSMPS" on={on || info?.state === 'starting'} disabled={!info?.available} onChange={(v) => void run(() => (v ? client.mcpStart() : client.mcpStop()))} />
      </Row>
      {info?.available && (
        <Row label="Folder for assistants" hint={info.folder || 'Assistants can read your pictures and videos and save new files only in a folder you choose. None chosen yet.'}>
          {info.folder ? (
            <>
              <button type="button" className="rs-btn" onClick={() => void run(() => client.mcpFolder('open'))}>Open</button>
              <button type="button" className="rs-btn" onClick={() => void run(() => client.mcpFolder('choose'))}>Change</button>
              <button type="button" className="rs-btn" onClick={() => void run(() => client.mcpFolder('forget'))}>Stop saving</button>
            </>
          ) : (
            <button type="button" className="rs-btn" onClick={() => void run(() => client.mcpFolder('choose'))}>Choose folder</button>
          )}
        </Row>
      )}
      <Row label="Start when RSMPS opens" hint="Turns the connection on by itself each time you open the app.">
        <Switch label="Start when RSMPS opens" on={!!info?.autoStart} disabled={!info?.available} onChange={(autoStart) => void run(() => client.mcpSettings({ autoStart }))} />
      </Row>
      <Row label="Port number" hint="Only change this if another program already uses it.">
        {info && <NumBox label="Port number" value={info.port} min={1024} max={65535} onCommit={(port) => void run(() => client.mcpSettings({ port: Math.round(port) }))} />}
      </Row>
      {on && line && (
        <Row label="Connect Claude Code" hint="Paste this line into a terminal once.">
          <div className="rs-set__copy"><code>{line}</code><button type="button" className="rs-btn" onClick={() => copy(line)}>Copy</button></div>
        </Row>
      )}
      {cmd && cmd.state !== 'unavailable' && (
        <Row
          label="Command line"
          hint={
            cmd.state === 'installed'
              ? `Installed. Type rsmps --help in a new terminal.${cmd.hint ? ` ${cmd.hint}` : ''}`
              : cmd.state === 'other'
                ? `Another program is already called rsmps here: ${cmd.path}`
                : 'Adds the rsmps command, so a terminal or another program can use RSMPS.'
          }
        >
          {cmd.state === 'installed' && <button type="button" className="rs-btn" onClick={() => setCommand('remove')}>Remove</button>}
          {cmd.state === 'missing' && <button type="button" className="rs-btn" onClick={() => setCommand('install')}>Install</button>}
        </Row>
      )}
      <Note>Only programs on this computer can connect. Assistants can read the pictures and videos in the folder, save new files and websites there, and never replace yours. Drawing uses your graphics card, so turn this off during a live show.</Note>
    </Section>
  );
}

export function AiSection() {
  if (isDesktop()) return <DesktopAi />;
  return (
    <Section title="AI assistant">
      <Note>
        Letting an AI assistant use RSMPS needs the desktop app, which has a switch for it right here. You can also set it up by hand:{' '}
        <a href={DOCS} target="_blank" rel="noopener noreferrer">read the setup guide</a>.
      </Note>
    </Section>
  );
}
