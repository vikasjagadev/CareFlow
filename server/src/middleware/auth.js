import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

function resolveSecret(envName) {
  if (process.env[envName]) return process.env[envName];
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing required production environment variable: ${envName}`);
  }
  return crypto.randomBytes(32).toString('hex');
}

const JWT_SECRET = resolveSecret('JWT_SECRET');
const JWT_REFRESH_SECRET = resolveSecret('JWT_REFRESH_SECRET');

function buildPayload(user) {
  return {
    sub: user._id?.toString() || user.sub || user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    hospitalId: user.hospitalId || 'hosp-pilot',
    departmentId: user.departmentId || null,
    clinicianId: user.clinicianId || null,
  };
}

export function signToken(user) {
  return jwt.sign(buildPayload(user), JWT_SECRET, { expiresIn: '1h' });
}

export function signRefreshToken(user) {
  return jwt.sign({ ...buildPayload(user), type: 'refresh' }, JWT_REFRESH_SECRET, {
    expiresIn: '7d',
  });
}

export function verifyRefreshToken(token) {
  const decoded = jwt.verify(token, JWT_REFRESH_SECRET);
  if (decoded.type !== 'refresh') {
    throw new Error('Invalid token type');
  }
  return decoded;
}

export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      req.user = jwt.verify(header.slice(7), JWT_SECRET);
    } catch {
      // ignore invalid token for optional routes
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    req.user = jwt.verify(header.slice(7), JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}
