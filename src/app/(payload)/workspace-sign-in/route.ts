import { getPayload } from 'payload'
import type { NextRequest } from 'next/server'
import config from '@payload-config'
import { workspaceSignInHandlers } from '@/lib/workspace-sign-in'

const handlers = workspaceSignInHandlers(() => getPayload({ config }))

export const GET = (request: NextRequest) => handlers.GET(request)
export const POST = (request: NextRequest) => handlers.POST(request)
