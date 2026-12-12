jest.mock('archiver', () => ({ TarArchive: jest.fn() }));

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types';
import { Repository } from 'typeorm';
import { EngineNotSupportedError } from '../src/common/errors/engine-not-supported.error';
import { Message, MessageDirection } from '../src/modules/message/entities/message.entity';
import { AppModule } from '../src/app.module';
import { applyGlobalValidation } from '../src/config/app-validation';
import { AuthService } from '../src/modules/auth/auth.service';
import { ApiKeyRole } from '../src/modules/auth/entities/api-key.entity';
import { MessageService } from '../src/modules/message/message.service';
import { Session } from '../src/modules/session/entities/session.entity';
import { SessionService } from '../src/modules/session/session.service';

describe('Team Inbox chat access', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    applyGlobalValidation(app);
    await app.init();
  });
  afterAll(async () => app?.close());

  it('isolates agent logins, reads and sends across sessions and transfers', async () => {
    const http = request(app.getHttpServer());
    const auth = app.get(AuthService);
    const { rawKey: adminKey } = await auth.createApiKey({ name: 'Inbox test admin', role: ApiKeyRole.ADMIN });
    const { rawKey: operatorKey } = await auth.createApiKey({ name: 'Inbox test operator', role: ApiKeyRole.OPERATOR });
    const sessions = app.get<Repository<Session>>(getRepositoryToken(Session, 'data'));
    const [first, second] = await sessions.save([{ name: 'First QR session' }, { name: 'Second QR session' }]);

    const chatIds = ['111@c.us', '222@c.us'];
    const engineChats = chatIds.map(id => ({ id, name: id, timestamp: 100 }));
    const engine = { getChats: async () => engineChats };
    const sessionService = app.get(SessionService);
    jest
      .spyOn(sessionService as unknown as { requireEngine: () => typeof engine }, 'requireEngine')
      .mockReturnValue(engine);
    const messageService = app.get(MessageService);
    const read = jest
      .spyOn(messageService, 'getChatHistory')
      .mockRejectedValue(new EngineNotSupportedError('getChatHistory'));
    const messages = app.get<Repository<Message>>(getRepositoryToken(Message, 'data'));
    await messages.save([
      {
        sessionId: first.id,
        chatId: '111@s.whatsapp.net',
        from: chatIds[0],
        to: '333@c.us',
        waMessageId: 'assigned-message',
        body: 'Stored reply',
        direction: MessageDirection.OUTGOING,
        timestamp: 123,
      },
      { sessionId: first.id, chatId: chatIds[1], from: chatIds[1], to: '333@c.us', body: 'Unassigned message' },
      { sessionId: second.id, chatId: chatIds[0], from: chatIds[0], to: '333@c.us', body: 'Other session message' },
    ]);
    const send = jest
      .spyOn(messageService, 'sendText')
      .mockResolvedValue({ messageId: 'test-message', timestamp: 100 });

    const root = '/api/team-inbox';
    const admin = `${root}/admin`;
    const agent = `${root}/agent`;
    const password = 'test password 1234';
    const create = (name: string) =>
      http
        .post(`${admin}/agents`)
        .set('X-API-Key', adminKey)
        .send({ name, email: `${name}@example.test`, password });
    const login = (name: string, secret = password) =>
      http.post(`${root}/login`).send({ email: `${name}@example.test`, password: secret });
    const chats = (prefix: string, sessionId = first.id) => `${prefix}/sessions/${sessionId}/chats`;
    const conversation = (prefix: string, chatId = chatIds[0], sessionId = first.id) =>
      `${chats(prefix, sessionId)}/${encodeURIComponent(chatId)}`;
    const assign = (agentId: string | null, sessionId = first.id) =>
      http
        .put(`${conversation(admin, chatIds[0], sessionId)}/assignment`)
        .set('X-API-Key', adminKey)
        .send({ agentId });
    const ids = (response: Response) => response.body.items.map((item: { id: string }) => item.id);

    await http.get(`${admin}/agents`).set('X-API-Key', operatorKey).expect(403);
    await http.get(`${agent}/sessions`).expect(401);
    const { body: alice } = await create('alice').expect(201);
    const { body: bob } = await create('bob').expect(201);
    expect(alice).toEqual({ id: expect.any(String), name: 'alice', email: 'alice@example.test', active: true });
    await create('alice').expect(409);
    await login('alice', 'wrong password').expect(401);
    const { body: aliceLogin } = await login('alice').expect(200);
    const { body: bobLogin } = await login('bob').expect(200);
    const aliceAuth = `Bearer ${aliceLogin.token}`;
    const bobAuth = `Bearer ${bobLogin.token}`;

    await http.get(`${admin}/agents`).set('Authorization', aliceAuth).expect(401);
    await http.get('/api/sessions').set('Authorization', aliceAuth).expect(401);
    expect(ids(await http.get(chats(admin)).set('X-API-Key', adminKey).expect(200))).toEqual(chatIds);
    expect(ids(await http.get(`${agent}/sessions`).set('Authorization', aliceAuth).expect(200))).toEqual([]);

    await assign(alice.id).expect(204);
    await assign(bob.id, second.id).expect(204);
    expect(ids(await http.get(`${agent}/sessions`).set('Authorization', aliceAuth).expect(200))).toEqual([first.id]);
    expect(ids(await http.get(chats(agent)).set('Authorization', aliceAuth).expect(200))).toEqual([chatIds[0]]);
    expect(ids(await http.get(chats(agent, second.id)).set('Authorization', aliceAuth).expect(200))).toEqual([]);
    await http
      .get(`${conversation(agent, chatIds[1])}/history`)
      .set('Authorization', aliceAuth)
      .expect(403);
    await http
      .get(`${conversation(agent, chatIds[0], second.id)}/history`)
      .set('Authorization', aliceAuth)
      .expect(403);
    await http
      .post(`${conversation(agent)}/reply`)
      .set('Authorization', bobAuth)
      .send({ text: 'Denied' })
      .expect(403);
    expect(read).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();

    await http
      .get(`${conversation(agent)}/history`)
      .set('Authorization', aliceAuth)
      .expect(200, [{ id: 'assigned-message', body: 'Stored reply', type: 'text', timestamp: 123, fromMe: true }]);
    await http
      .post(`${conversation(agent)}/reply`)
      .set('Authorization', aliceAuth)
      .send({ text: 'Allowed', chatId: chatIds[1] })
      .expect(400);
    await http
      .post(`${conversation(agent)}/reply`)
      .set('Authorization', aliceAuth)
      .send({ text: 'Allowed' })
      .expect(201);
    expect(send).toHaveBeenCalledWith(first.id, { chatId: chatIds[0], text: 'Allowed' });

    await assign(bob.id).expect(204);
    await http
      .get(`${conversation(agent)}/history`)
      .set('Authorization', aliceAuth)
      .expect(403);
    await http
      .post(`${conversation(agent)}/reply`)
      .set('Authorization', aliceAuth)
      .send({ text: 'Denied' })
      .expect(403);
    await http
      .get(`${conversation(agent)}/history`)
      .set('Authorization', bobAuth)
      .expect(200);

    await assign(null).expect(204);
    await http
      .get(`${conversation(agent)}/history`)
      .set('Authorization', bobAuth)
      .expect(403);
    await http.post(`${agent}/logout`).set('Authorization', aliceAuth).expect(204);
    await http.get(`${agent}/sessions`).set('Authorization', aliceAuth).expect(401);
    await http.patch(`${admin}/agents/${bob.id}/deactivate`).set('X-API-Key', adminKey).expect(204);
    await http.get(`${agent}/sessions`).set('Authorization', bobAuth).expect(401);
    await login('bob').expect(401);
  });
});
