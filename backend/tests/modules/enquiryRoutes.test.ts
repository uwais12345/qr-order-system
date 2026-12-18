import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../src/modules/enquiries/enquiry.service.js', async () => {
  const { z } = await import('zod');
  return { enquirySchema: z.object({ ok: z.literal(true) }), submitEnquiry: vi.fn(async () => ({ reference: 'BQ-test' })) };
});
import { enquiryRouter } from '../../src/modules/enquiries/enquiry.routes.js';
describe('enquiry route protection', () => {
  it('limits repeated invalid submissions', async () => {
    const app = express();
    app.use(express.json());
    app.use('/enquiries', enquiryRouter);
    for (let i = 0; i < 8; i++) expect((await request(app).post('/enquiries').send({})).status).toBe(400);
    expect((await request(app).post('/enquiries').send({})).status).toBe(429);
  });
});
