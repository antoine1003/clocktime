import { useState } from 'react';
import { Alert, Button, Center, Paper, PasswordInput, Stack, TextInput, Title } from '@mantine/core';
import { IconClockHour4 } from '@tabler/icons-react';
import { api } from '../api.js';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await api.post('/auth/login', { email, password }); onLogin(); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <Center mih="100vh" p="md">
      <Paper withBorder shadow="md" radius="lg" p="xl" w={360} component="form" onSubmit={submit}>
        <Stack>
          <Title order={2} ta="center"><IconClockHour4 size={26} style={{ verticalAlign: -4 }} /> Clocktime</Title>
          <TextInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required data-autofocus />
          <PasswordInput label="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {error && <Alert color="red" variant="light">{error}</Alert>}
          <Button type="submit" loading={busy}>Se connecter</Button>
        </Stack>
      </Paper>
    </Center>
  );
}
