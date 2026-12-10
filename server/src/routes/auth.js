import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/index.js';
import {
  requireAuth,
  requireRole,
  signRefreshToken,
  signToken,
  verifyRefreshToken,
} from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const registerSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(6),
  role: z
    .enum(['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'HOSPITAL_ADMIN', 'SUPER_ADMIN', 'COORDINATOR', 'CLINICIAN'])
    .optional()
    .default('PATIENT'),
  hospitalId: z.string().optional().default('hosp-pilot'),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

function formatUser(user) {
  return {
    id: user._id?.toString() || user.sub,
    email: user.email,
    name: user.name,
    role: user.role,
    hospitalId: user.hospitalId || 'hosp-pilot',
    departmentId: user.departmentId || null,
    clinicianId: user.clinicianId || null,
  };
}

export function createAuthRouter() {
  const router = express.Router();

  router.post('/register', validateBody(registerSchema), async (req, res) => {
    const { email, name, password, role, hospitalId } = req.validated;
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ email, name, passwordHash, role, hospitalId });
    res.status(201).json({
      token: signToken(user),
      refreshToken: signRefreshToken(user),
      user: formatUser(user),
    });
  });

  router.post('/login', validateBody(loginSchema), async (req, res) => {
    const { email, password } = req.validated;
    const user = await User.findOne({ email });
    if (!user) return res.status(401).json({ error: 'Invalid email or password.' });

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) return res.status(401).json({ error: 'Invalid email or password.' });

    res.json({
      token: signToken(user),
      refreshToken: signRefreshToken(user),
      user: formatUser(user),
    });
  });

  router.post('/refresh', validateBody(refreshSchema), async (req, res) => {
    try {
      const decoded = verifyRefreshToken(req.validated.refreshToken);
      const user = await User.findById(decoded.sub);
      if (!user) return res.status(401).json({ error: 'User not found.' });
      res.json({
        token: signToken(user),
        refreshToken: signRefreshToken(user),
        user: formatUser(user),
      });
    } catch {
      return res.status(401).json({ error: 'Invalid or expired refresh token.' });
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  router.get('/admin-check', requireAuth, requireRole('HOSPITAL_ADMIN', 'SUPER_ADMIN'), (req, res) => {
    res.json({ ok: true, role: req.user.role });
  });

  return router;
}
