import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { AuthLoginResponseDto, AuthUserDto } from '@potenza/shared';
import type { CookieOptions, Request, Response } from 'express';
import { AllowPasswordChangeRequired } from '../../common/decorators/allow-password-change-required.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequestMeta } from '../../common/decorators/request-meta.decorator';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import type { EnvConfig } from '../../config/env.schema';
import { AuthService, REFRESH_COOKIE_NAME } from './auth.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';

@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  @Post('login')
  @Public()
  @Throttle({ default: { limit: () => (process.env.NODE_ENV === 'test' ? 100 : 10), ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthLoginResponseDto> {
    const result = await this.authService.login(dto, meta);
    res.cookie(
      REFRESH_COOKIE_NAME,
      result.refreshToken,
      this.buildCookieOptions(result.refreshMaxAgeMs, req),
    );
    return result.response;
  }

  @Post('refresh')
  @Public()
  @Throttle({ default: { limit: () => (process.env.NODE_ENV === 'test' ? 200 : 30), ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthLoginResponseDto> {
    const rawToken = this.extractRefreshCookie(req);
    try {
      const result = await this.authService.refresh(rawToken, meta);
      res.cookie(
        REFRESH_COOKIE_NAME,
        result.refreshToken,
        this.buildCookieOptions(result.refreshMaxAgeMs, req),
      );
      return result.response;
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE_NAME, this.buildCookieOptions(0, req));
      throw error;
    }
  }

  @Post('logout')
  @AllowPasswordChangeRequired()
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const rawToken = this.extractRefreshCookie(req);
    await this.authService.logout(user, rawToken, meta);
    res.clearCookie(REFRESH_COOKIE_NAME, this.buildCookieOptions(0, req));
  }

  @Post('change-password')
  @AllowPasswordChangeRequired()
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthLoginResponseDto> {
    const result = await this.authService.changePassword(user, dto, meta);
    res.cookie(
      REFRESH_COOKIE_NAME,
      result.refreshToken,
      this.buildCookieOptions(result.refreshMaxAgeMs, req),
    );
    return result.response;
  }

  @Get('me')
  @AllowPasswordChangeRequired()
  async me(@CurrentUser() user: AuthenticatedUser): Promise<AuthUserDto> {
    return this.authService.getMe(user.id);
  }

  private extractRefreshCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const raw = cookies?.[REFRESH_COOKIE_NAME];
    return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
  }

  private buildCookieOptions(maxAgeMs: number, req?: Request): CookieOptions {
    const forwardedProto = req?.headers?.['x-forwarded-proto'];
    const isHttpsBehindProxy =
      Boolean(req?.secure) ||
      (typeof forwardedProto === 'string' &&
        forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https');

    const secure =
      this.configService.get('COOKIE_SECURE', { infer: true }) ||
      this.configService.get('NODE_ENV', { infer: true }) === 'production' ||
      isHttpsBehindProxy;
    const sameSite = this.configService.get('COOKIE_SAME_SITE', { infer: true });
    const domain = this.configService.get('COOKIE_DOMAIN', { infer: true });

    return {
      httpOnly: true,
      secure,
      sameSite,
      path: '/api/v1/auth',
      maxAge: maxAgeMs,
      ...(domain && domain.trim().length > 0 ? { domain: domain.trim() } : {}),
    };
  }
}
