import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const app = new Hono();

app.use('/api/*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
}));

const GOOGLE_KEYS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

function getSupabase(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error('Supabase environment variables are missing');
  }

  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY);
}

async function authenticate(c, next) {
  try {
    const authHeader = c.req.header('Authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return c.json({ error: 'Authentication token required' }, 401);
    }

    const token = authHeader.slice(7);
    const projectId = c.env.FIREBASE_PROJECT_ID;

    if (!projectId) {
      throw new Error('Firebase project ID is not configured');
    }

    const { payload } = await jwtVerify(token, GOOGLE_KEYS, {
      algorithms: ['RS256'],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
    });

    if (!payload.sub) {
      return c.json({ error: 'Invalid authentication token' }, 401);
    }

    c.set('user', {
      uid: payload.sub,
      email: payload.email || null,
      name: payload.name || null,
    });

    await next();
  } catch (error) {
    console.error('Firebase token verification failed:', error.message);
    return c.json({ error: 'Invalid authentication token' }, 401);
  }
}

app.get('/', (c) => c.json({
  message: 'SignBridge AI API is running',
}));

// GET CURRENT USER
app.get('/api/users/me', authenticate, async (c) => {
  try {
    const user = c.get('user');
    const supabase = getSupabase(c.env);

    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('firebase_uid', user.uid)
      .maybeSingle();

    if (error) throw error;

    return c.json({
      exists: !!data,
      user: data || null,
    });
  } catch (error) {
    console.error('Error checking user:', error.message);
    return c.json({ error: 'Failed to check user' }, 500);
  }
});

// CREATE USER PROFILE
app.post('/api/users', authenticate, async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json();
    const { full_name, username } = body;

    if (!username) {
      return c.json({ error: 'Username is required' }, 400);
    }

    const supabase = getSupabase(c.env);

    const { data: existingUser, error: lookupError } = await supabase
      .from('users')
      .select('*')
      .eq('firebase_uid', user.uid)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (existingUser) {
      return c.json({
        message: 'User already exists',
        user: existingUser,
      });
    }

    const { data: newUser, error } = await supabase
      .from('users')
      .insert([{
        firebase_uid: user.uid,
        full_name: full_name || user.name || null,
        email: user.email,
        username,
      }])
      .select()
      .single();

    if (error) throw error;

    return c.json({
      message: 'User profile created successfully',
      user: newUser,
    }, 201);
  } catch (error) {
    console.error('Error creating user:', error.message);
    return c.json({ error: 'Failed to create user' }, 500);
  }
});

// SUBMIT FEEDBACK
app.post('/api/feedback', authenticate, async (c) => {
  try {
    const user = c.get('user');
    const { expression, feedback_text } = await c.req.json();

    const validExpressions = [
      'Very Happy',
      'Happy',
      'Neutral',
      'Sad',
      'Very Sad',
    ];

    if (!validExpressions.includes(expression)) {
      return c.json({
        success: false,
        message: 'Invalid or missing expression',
      }, 400);
    }

    const feedbackText = String(feedback_text || '').trim();

    if (!feedbackText) {
      return c.json({
        success: false,
        message: 'Feedback text cannot be empty',
      }, 400);
    }

    const supabase = getSupabase(c.env);

    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('full_name, username, email')
      .eq('firebase_uid', user.uid)
      .maybeSingle();

    if (profileError) throw profileError;

    const userName =
      profile?.full_name || profile?.username || user.name || null;

    const userEmail = profile?.email || user.email || null;

    const { error } = await supabase
      .from('feedback')
      .insert([{
        user_id: user.uid,
        user_name: userName,
        user_email: userEmail,
        expression,
        feedback_text: feedbackText,
      }]);

    if (error) throw error;

    return c.json({
      success: true,
      message: 'Feedback submitted successfully',
    }, 201);
  } catch (error) {
    console.error('Feedback submission failed:', error.message);
    return c.json({
      success: false,
      message: 'Failed to submit feedback',
    }, 500);
  }
});

export default app;
