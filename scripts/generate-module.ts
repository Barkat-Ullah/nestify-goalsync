/**
 * Prisma model -> NestJS CRUD module
 * Usage: npm run generate:module -- <ModelName>
 *    or: node scripts/generate-module.ts <ModelName>
 */
import fs from 'node:fs';
import path from 'node:path';
import prismaInternals from '@prisma/internals';

const { getDMMF } = prismaInternals;

/* ============ CONFIG ============ */
const ROOT = path.resolve(import.meta.dirname, '..');

interface GeneratorConfig {
  modulesDir: string;
  appModule: string;
  prismaDir: string;
  prismaModule: string;
  prismaService: string;
  prismaClient: string;
  commonIndex: string;
  ownerFields: readonly string[];
  hiddenFields: readonly string[];
  blockedModels: readonly string[];
}

const CONFIG: GeneratorConfig = {
  modulesDir: 'src/modules',
  appModule: 'src/app.module.ts',
  prismaDir: 'prisma',
  prismaModule: 'src/prisma/prisma.module.js',
  prismaService: 'src/prisma/prisma.service.js',
  prismaClient: 'src/generated/prisma/client.js',
  commonIndex: 'src/common/index.js',
  ownerFields: ['adminId', 'userId', 'createdById', 'senderId', 'followerId'],
  hiddenFields: [
    'password',
    'passwordHash',
    'refreshToken',
    'refreshTokenHash',
    'accessToken',
    'tokenHash',
    'resetToken',
    'otp',
    'otpCode',
    'codeHash',
  ],
  blockedModels: [
    'User',
    'UserSession',
    'OtpVerification',
    'UserSubscription',
    'PaymentHistory',
  ],
};

type DmmfDocument = Awaited<ReturnType<typeof getDMMF>>;
type DmmfModel = DmmfDocument['datamodel']['models'][number];
type DmmfField = DmmfModel['fields'][number];

/* ============ UTILS ============ */
const lowerFirst = (s: string): string => s[0].toLowerCase() + s.slice(1);

const kebab = (s: string): string =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();

const isSensitiveField = (name: string): boolean =>
  CONFIG.hiddenFields.includes(name) ||
  /(password|tokenHash|codeHash|refreshToken|accessToken|resetToken|otpCode|^otp$|Otp$)/i.test(
    name,
  );

const readSchema = (dir: string): string =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .map((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return e.name === 'migrations' ? '' : readSchema(full);
      return e.name.endsWith('.prisma') ? fs.readFileSync(full, 'utf8') : '';
    })
    .join('\n');

const rel = (fromDir: string, target: string): string => {
  if (!target.startsWith('src/')) return target;
  const r = path
    .relative(fromDir, path.join(ROOT, target))
    .split(path.sep)
    .join('/');
  return r.startsWith('.') ? r : `./${r}`;
};

const toSourceTsPath = (jsTarget: string): string =>
  path.join(ROOT, jsTarget.replace(/\.js$/, '.ts'));

function assertProjectPrerequisites(): void {
  const requiredFiles = [
    CONFIG.prismaModule,
    CONFIG.prismaService,
    CONFIG.commonIndex,
    'src/common/decorators/protected.decorator.ts',
    'src/common/decorators/current-user.decorator.ts',
    'src/common/guards/auth.guard.ts',
    'src/common/guards/roles.guard.ts',
    ...(CONFIG.prismaClient.startsWith('src/') ? [CONFIG.prismaClient] : []),
  ];

  for (const target of requiredFiles) {
    const filePath = target.endsWith('.ts')
      ? path.join(ROOT, target)
      : toSourceTsPath(target);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Required project file is missing: ${filePath}`);
    }
  }
}

/* ============ TEMPLATE BUILDER ============ */
function build(
  model: DmmfModel,
  schema: string,
  moduleDir: string,
): Record<string, string> {
  const Name = model.name;
  const name = lowerFirst(Name);
  const file = kebab(Name);
  const dtoDir = path.join(moduleDir, 'dto');
  const scalars = model.fields.filter((f) => f.kind !== 'object');
  const has = (n: string): boolean => scalars.some((f) => f.name === n);

  const idField = scalars.find((f) => f.isId);
  if (!idField || !['String', 'Int'].includes(idField.type)) {
    throw new Error('Only single String or Int @id fields are supported');
  }
  const idType = idField.type === 'Int' ? 'number' : 'string';

  const deletedAtField = scalars.find(
    (f) => f.name === 'deletedAt' && f.type === 'DateTime',
  );
  const isDeletedField = scalars.find(
    (f) => f.name === 'isDeleted' && f.type === 'Boolean',
  );
  const softDeleteField = deletedAtField ?? isDeletedField;
  const softDeleteMode: 'deletedAt' | 'isDeleted' | null = deletedAtField
    ? 'deletedAt'
    : isDeletedField
      ? 'isDeleted'
      : null;

  const toggle = scalars.find(
    (f) => ['isActive', 'status'].includes(f.name) && f.type === 'Boolean',
  );
  const matchedOwners = scalars.filter((f) =>
    CONFIG.ownerFields.includes(f.name),
  );
  if (matchedOwners.length > 1) {
    console.warn(
      `Warning: ${Name} matched multiple ownerFields (${matchedOwners.map((f) => f.name).join(', ')}); using '${matchedOwners[0].name}'.`,
    );
  }
  const owner = matchedOwners[0];
  const ownerType = owner?.type === 'Int' ? 'number' : 'string';

  if (owner && owner.type !== 'String') {
    console.warn(
      `Warning: ${owner.name} has Prisma type ${owner.type}; JwtPayload.sub is string.`,
    );
  }
  if (!owner) {
    console.warn(
      `Warning: ${Name} has no owner field (${CONFIG.ownerFields.join(', ')}); write routes will require @Protected(Role.ADMIN).`,
    );
  }

  const modelBlock =
    (
      schema.match(
        new RegExp(`model\\s+${Name}\\s*\\{([\\s\\S]*?)\\r?\\n\\s*\\}`),
      ) || []
    )[1] || '';
  const isUuid = (f: DmmfField): boolean =>
    f.nativeType?.[0] === 'Uuid' ||
    new RegExp(`^\\s*${f.name}\\s.*@db\\.Uuid`, 'm').test(modelBlock);
  const isObjectId = (f: DmmfField): boolean =>
    new RegExp(`^\\s*${f.name}\\s.*@db\\.ObjectId`, 'm').test(modelBlock);

  const provider =
    (schema.match(/datasource\s+\w+\s*\{[^}]*?provider\s*=\s*"(\w+)"/) ||
      [])[1] ?? '';
  const insensitive = ['postgresql', 'mongodb', 'cockroachdb'].includes(
    provider,
  )
    ? ", mode: 'insensitive' as const"
    : '';

  /* ---- Zod Schemas ---- */
  const skipInWrite = new Set<string>(['createdAt', 'updatedAt']);
  if (softDeleteField) skipInWrite.add(softDeleteField.name);
  if (owner) skipInWrite.add(owner.name);

  const schemaEnums = new Set<string>();
  let needsPrismaJsonType = false;

  const createSchemaEntries: string[] = [];
  const updateSchemaEntries: string[] = [];

  for (const f of scalars) {
    if (
      f.isId ||
      f.isUpdatedAt ||
      skipInWrite.has(f.name) ||
      isSensitiveField(f.name)
    ) {
      continue;
    }

    let base: string | null = null;
    const optional = !f.isRequired || f.hasDefaultValue;

    if (f.kind === 'enum') {
      schemaEnums.add(f.type);
      base = `z.nativeEnum(${f.type})`;
    } else if (f.type === 'String') {
      if (isUuid(f)) {
        base = 'z.string().uuid()';
      } else if (isObjectId(f)) {
        base = "z.string().regex(/^[a-f\\d]{24}$/i, 'Invalid ObjectId')";
      } else {
        base =
          f.isRequired && !f.hasDefaultValue
            ? 'z.string().trim().min(1)'
            : 'z.string().trim()';
      }
    } else if (f.type === 'Int') {
      base = 'z.number().int()';
    } else if (f.type === 'Float' || f.type === 'Decimal') {
      base = 'z.number()';
    } else if (f.type === 'Boolean') {
      base = 'z.boolean()';
    } else if (f.type === 'DateTime') {
      base = 'z.coerce.date()';
    } else if (f.type === 'Json') {
      needsPrismaJsonType = true;
      base =
        "z.custom<Prisma.InputJsonValue>((val) => val !== undefined, 'Must be a valid JSON value')";
    } else {
      console.warn(
        `Warning: '${f.name}' (${f.type}) was skipped in create${Name}Schema; add it manually if needed.`,
      );
      continue;
    }

    const typedExpr = f.isList ? `z.array(${base})` : base;
    const createExpr =
      !f.isRequired && !f.isList
        ? `${typedExpr}.nullable().optional()`
        : optional
          ? `${typedExpr}.optional()`
          : typedExpr;
    const updateExpr =
      !f.isRequired && !f.isList
        ? `${typedExpr}.nullable().optional()`
        : `${typedExpr}.optional()`;

    createSchemaEntries.push(`  ${f.name}: ${createExpr},`);
    updateSchemaEntries.push(`    ${f.name}: ${updateExpr},`);
  }

  const visible = scalars.filter(
    (f) => !isSensitiveField(f.name) && f.name !== softDeleteField?.name,
  );
  const sortable = visible
    .filter((f) => !f.isList && f.type !== 'Json')
    .map((f) => f.name);
  const defaultSort = visible.some((f) => f.name === 'createdAt')
    ? 'createdAt'
    : idField.name;
  const searchable = visible
    .filter(
      (f) =>
        f.kind === 'scalar' &&
        f.type === 'String' &&
        !f.isList &&
        !f.isId &&
        !f.name.endsWith('Id') &&
        !isUuid(f) &&
        !isObjectId(f),
    )
    .map((f) => f.name);
  const filters = visible.filter(
    (f) =>
      !f.isList &&
      !f.isId &&
      f !== owner &&
      (f.kind === 'enum' || (f.name.endsWith('Id') && f.type === 'String')),
  );
  for (const f of filters) {
    if (f.kind === 'enum') {
      schemaEnums.add(f.type);
    }
  }
  const hasCreatedAt = has('createdAt') && !isSensitiveField('createdAt');

  const prismaClientImportForSchema = (() => {
    const named: string[] = [];
    if (needsPrismaJsonType) named.push('type Prisma');
    named.push(...[...schemaEnums].sort());
    return named.length > 0
      ? `import { ${named.join(', ')} } from '${rel(dtoDir, CONFIG.prismaClient)}';\n`
      : '';
  })();

  const idParamValidator =
    idType === 'number'
      ? 'z.coerce.number().int().positive()'
      : isUuid(idField)
        ? "z.string().uuid('Parameter id must be a valid UUID')"
        : isObjectId(idField)
          ? "z.string().regex(/^[a-f\\d]{24}$/i, 'Invalid ObjectId')"
          : 'z.string().trim().min(1)';

  const filterSchemaEntries = filters.map((f) => {
    const inner =
      f.kind === 'enum'
        ? `z.nativeEnum(${f.type}).optional()`
        : isUuid(f)
          ? 'z.string().uuid().optional()'
          : isObjectId(f)
            ? "z.string().regex(/^[a-f\\d]{24}$/i, 'Invalid ObjectId').optional()"
            : 'z.string().trim().min(1).optional()';
    return `  ${f.name}: z.preprocess(emptyStringToUndefined, ${inner}),`;
  });

  const schemaFile = `import { z } from 'zod';
${prismaClientImportForSchema}
const emptyStringToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const idParamSchema = ${idParamValidator};

export const create${Name}Schema = z.strictObject({
${createSchemaEntries.join('\n')}
});

export type Create${Name}Input = z.infer<typeof create${Name}Schema>;

${
  updateSchemaEntries.length > 0
    ? `export const update${Name}Schema = z
  .strictObject({
${updateSchemaEntries.join('\n')}
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });`
    : `export const update${Name}Schema = z.strictObject({});`
}

export type Update${Name}Input = z.infer<typeof update${Name}Schema>;

export const query${Name}Schema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  searchTerm: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().min(1).max(120).optional(),
  ),
  sortBy: z
    .enum([${sortable.map((s) => `'${s}'`).join(', ')}])
    .default('${defaultSort}'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
${
  hasCreatedAt
    ? `  createdAt: z.preprocess(
    emptyStringToUndefined,
    z
      .string()
      .regex(
        /^\\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\\d|3[01]))?$/,
        'createdAt must be in YYYY-MM or YYYY-MM-DD format',
      )
      .optional(),
  ),\n`
    : ''
}${filterSchemaEntries.length > 0 ? `${filterSchemaEntries.join('\n')}\n` : ''}});

export type Query${Name}Input = z.infer<typeof query${Name}Schema>;
`;

  /* ---- Select ---- */
  const select = `import type { Prisma } from '${rel(moduleDir, CONFIG.prismaClient)}';

// Customize selected fields or uncomment relations as needed
export const ${name}Select = {
${model.fields
  .filter(
    (f) => !isSensitiveField(f.name) && f.name !== softDeleteField?.name,
  )
  .map((f) =>
    f.kind === 'object'
      ? `  // ${f.name}: { select: { id: true } },`
      : `  ${f.name}: true,`,
  )
  .join('\n')}
} satisfies Prisma.${Name}Select;
`;

  /* ---- Service ---- */
  const notDeletedFilter =
    softDeleteMode === 'deletedAt'
      ? 'deletedAt: null'
      : softDeleteMode === 'isDeleted'
        ? 'isDeleted: false'
        : '';
  const notDeletedProp = notDeletedFilter ? `, ${notDeletedFilter}` : '';
  const serviceCommonImports = owner
    ? ['ForbiddenException', 'Injectable', 'NotFoundException']
    : ['Injectable', 'NotFoundException'];
  const prismaClientImports = owner
    ? ['Role', 'type Prisma']
    : ['type Prisma'];
  const authParams = owner
    ? `, requesterId: ${ownerType}, requesterRole: Role`
    : '';
  const authArgs = owner ? ', requesterId, requesterRole' : '';

  const destructuredFilterNames = filters.map((f) => f.name);
  const queryDestructureFields = [
    'page',
    'limit',
    ...(searchable.length > 0 ? ['searchTerm'] : []),
    'sortBy',
    'sortOrder',
    ...(hasCreatedAt ? ['createdAt'] : []),
    ...destructuredFilterNames,
  ];
  const explicitFilterChecks = destructuredFilterNames
    .map(
      (fieldName) =>
        `    if (${fieldName} !== undefined) {\n      and.push({ ${fieldName} });\n    }`,
    )
    .join('\n');

  const service = `import { ${serviceCommonImports.join(', ')} } from '@nestjs/common';
import { createPaginatedResult } from '${rel(moduleDir, CONFIG.commonIndex)}';
import { ${prismaClientImports.join(', ')} } from '${rel(moduleDir, CONFIG.prismaClient)}';
import { PrismaService } from '${rel(moduleDir, CONFIG.prismaService)}';
import type {
  Create${Name}Input,
  Query${Name}Input,
  Update${Name}Input,
} from './dto/${file}.schema.js';
import { ${name}Select } from './${file}.select.js';

// TODO: Review access rules and related-record checks for ${Name}
@Injectable()
export class ${Name}Service {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: Create${Name}Input${owner ? `, ${owner.name}: ${ownerType}` : ''}) {
    return this.prisma.${name}.create({
      data: { ...dto${owner ? `, ${owner.name}` : ''} },
      select: ${name}Select,
    });
  }

  async findAll(
    query: Query${Name}Input${owner ? `, requesterId: ${ownerType}, requesterRole: Role, onlyMine = false` : ''},
  ) {
    const { ${queryDestructureFields.join(', ')} } = query;
    const and: Prisma.${Name}WhereInput[] = [${notDeletedFilter ? `{ ${notDeletedFilter} }` : ''}];
${
  owner
    ? `    if (onlyMine || requesterRole !== Role.ADMIN) {\n      and.push({ ${owner.name}: requesterId });\n    }\n`
    : ''
}${explicitFilterChecks ? `${explicitFilterChecks}\n` : ''}${
  searchable.length > 0
    ? `    if (searchTerm) {
      and.push({
        OR: [
${searchable.map((s) => `          { ${s}: { contains: searchTerm${insensitive} } },`).join('\n')}
        ],
      });
    }
`
    : ''
}${
  hasCreatedAt
    ? `    if (createdAt) {
      const [year, month, day] = createdAt.split('-').map(Number);
      const gte = new Date(Date.UTC(year, month - 1, day ?? 1));
      const lt = day
        ? new Date(Date.UTC(year, month - 1, day + 1))
        : new Date(Date.UTC(year, month, 1));
      and.push({ createdAt: { gte, lt } });
    }
`
    : ''
}
    const where: Prisma.${Name}WhereInput = and.length > 0 ? { AND: and } : {};
    const [data, total] = await Promise.all([
      this.prisma.${name}.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: ${name}Select,
      }),
      this.prisma.${name}.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  async findOne(id: ${idType}${authParams}) {
    const result = await this.prisma.${name}.findFirst({
      where: { ${idField.name}: id${notDeletedProp} },
      select: ${name}Select,
    });
    if (!result) throw new NotFoundException('${Name} not found');
${owner ? `    this.assertOwnership(result.${owner.name}, requesterId, requesterRole);\n` : ''}    return result;
  }

  async update(id: ${idType}, dto: Update${Name}Input${authParams}) {
    await this.findOne(id${authArgs});
    return this.prisma.${name}.update({
      where: { ${idField.name}: id },
      data: { ...dto },
      select: ${name}Select,
    });
  }
${
  toggle
    ? `
  async toggle(id: ${idType}${authParams}) {
    const current = await this.findOne(id${authArgs});
    return this.prisma.${name}.update({
      where: { ${idField.name}: id },
      data: { ${toggle.name}: !current.${toggle.name} },
      select: ${name}Select,
    });
  }
`
    : ''
}${
  softDeleteMode
    ? `
  async softRemove(id: ${idType}${authParams}) {
    await this.findOne(id${authArgs});
    return this.prisma.${name}.update({
      where: { ${idField.name}: id },
      data: { ${softDeleteMode === 'deletedAt' ? 'deletedAt: new Date()' : 'isDeleted: true'} },
      select: ${name}Select,
    });
  }
`
    : ''
}
  async remove(id: ${idType}${authParams}) {
    const existing = await this.prisma.${name}.findUnique({
      where: { ${idField.name}: id },
      select: { ${idField.name}: true${owner ? `, ${owner.name}: true` : ''} },
    });
    if (!existing) throw new NotFoundException('${Name} not found');
${owner ? `    this.assertOwnership(existing.${owner.name}, requesterId, requesterRole);\n` : ''}    return this.prisma.${name}.delete({
      where: { ${idField.name}: id },
      select: ${name}Select,
    });
  }
${
  owner
    ? `
  private assertOwnership(
    ownerId: ${ownerType}${owner.isRequired ? '' : ' | null'},
    requesterId: ${ownerType},
    requesterRole: Role,
  ): void {
    if (ownerId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to access this ${Name} record',
      );
    }
  }
`
    : ''
}}
`;

  /* ---- Controller ---- */
  const nestImports = [
    'Body',
    'Controller',
    'Delete',
    'Get',
    'HttpCode',
    'HttpStatus',
    'Param',
    'Patch',
    'Post',
    'Query',
  ];
  const commonImports = owner
    ? ['CurrentUser', 'Protected', 'type JwtPayload']
    : ['Protected'];
  const writeGuard = owner ? '@Protected()' : '@Protected(Role.ADMIN)';
  const readGuard = '@Protected()';
  const currentUserArg = '@CurrentUser() user: JwtPayload';
  const idParam = `@Param('id', { schema: idParamSchema }) id: ${idType}`;

  const routes = [
    `  ${writeGuard}
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body({ schema: create${Name}Schema }) body: Create${Name}Input,${owner ? `\n    ${currentUserArg},` : ''}
  ) {
    return this.${name}Service.create(body${owner ? ', user.sub' : ''});
  }`,
    `  ${readGuard}
  @Get()
  findAll(
    @Query({ schema: query${Name}Schema }) query: Query${Name}Input,${owner ? `\n    ${currentUserArg},` : ''}
  ) {
    return this.${name}Service.findAll(query${owner ? ', user.sub, user.role' : ''});
  }`,
    owner
      ? `  ${readGuard}
  @Get('my')
  findMine(
    @Query({ schema: query${Name}Schema }) query: Query${Name}Input,
    ${currentUserArg},
  ) {
    return this.${name}Service.findAll(query, user.sub, user.role, true);
  }`
      : null,
    `  ${readGuard}
  @Get(':id')
  findOne(${idParam}${owner ? `, ${currentUserArg}` : ''}) {
    return this.${name}Service.findOne(id${owner ? ', user.sub, user.role' : ''});
  }`,
    `  ${writeGuard}
  @Patch(':id')
  update(
    ${idParam},
    @Body({ schema: update${Name}Schema }) body: Update${Name}Input,${owner ? `\n    ${currentUserArg},` : ''}
  ) {
    return this.${name}Service.update(id, body${owner ? ', user.sub, user.role' : ''});
  }`,
    toggle
      ? `  ${writeGuard}
  @Patch(':id/toggle-status')
  toggle(${idParam}${owner ? `, ${currentUserArg}` : ''}) {
    return this.${name}Service.toggle(id${owner ? ', user.sub, user.role' : ''});
  }`
      : null,
    softDeleteMode
      ? `  ${writeGuard}
  @Delete(':id/soft')
  @HttpCode(HttpStatus.OK)
  softRemove(${idParam}${owner ? `, ${currentUserArg}` : ''}) {
    return this.${name}Service.softRemove(id${owner ? ', user.sub, user.role' : ''});
  }`
      : null,
    `  ${writeGuard}
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  remove(${idParam}${owner ? `, ${currentUserArg}` : ''}) {
    return this.${name}Service.remove(id${owner ? ', user.sub, user.role' : ''});
  }`,
  ].filter((route): route is string => route !== null);

  const controller = `import {
  ${nestImports.join(',\n  ')},
} from '@nestjs/common';
import {
  ${commonImports.join(',\n  ')},
} from '${rel(moduleDir, CONFIG.commonIndex)}';
${owner ? '' : `import { Role } from '${rel(moduleDir, CONFIG.prismaClient)}';\n`}import {
  create${Name}Schema,
  idParamSchema,
  query${Name}Schema,
  update${Name}Schema,
  type Create${Name}Input,
  type Query${Name}Input,
  type Update${Name}Input,
} from './dto/${file}.schema.js';
import { ${Name}Service } from './${file}.service.js';

// TODO: Review access rules for ${Name}
@Controller('${file}')
export class ${Name}Controller {
  constructor(private readonly ${name}Service: ${Name}Service) {}

${routes.join('\n\n')}
}
`;

  const createDtoStub = `export class Create${Name}Dto {}
`;

  const updateDtoStub = `import { PartialType } from '@nestjs/mapped-types';
import { Create${Name}Dto } from './create-${file}.dto.js';

export class Update${Name}Dto extends PartialType(Create${Name}Dto) {}
`;

  const entityStub = `export class ${Name} {}
`;

  const controllerSpec = `import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
} from '${rel(moduleDir, CONFIG.commonIndex)}';
import { ${Name}Controller } from './${file}.controller.js';
import { ${Name}Service } from './${file}.service.js';

describe('${Name}Controller', () => {
  let controller: ${Name}Controller;

  const ${name}ServiceMock = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
${toggle ? '    toggle: vi.fn(),\n' : ''}${softDeleteMode ? '    softRemove: vi.fn(),\n' : ''}    remove: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      controllers: [${Name}Controller],
      providers: [{ provide: ${Name}Service, useValue: ${name}ServiceMock }],
    })
      .overrideGuard(ApiKeyGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ApiAccessTokenGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<${Name}Controller>(${Name}Controller);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
`;

  const sampleId = idType === 'number' ? '1' : "'record-1'";
  const missingId = idType === 'number' ? '999' : "'missing-id'";
  const sampleOwnerId = owner?.type === 'Int' ? '1' : "'user-1'";
  const ownerRecordId = owner?.type === 'Int' ? '1' : "'owner-user'";
  const otherOwnerId = owner?.type === 'Int' ? '2' : "'other-user'";

  const serviceSpec = `import {
  ${owner ? 'ForbiddenException,\n  ' : ''}NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
${owner ? `import { Role } from '${rel(moduleDir, CONFIG.prismaClient)}';\n` : ''}import { PrismaService } from '${rel(moduleDir, CONFIG.prismaService)}';
import { ${Name}Service } from './${file}.service.js';

describe('${Name}Service', () => {
  let service: ${Name}Service;

  const prismaMock = {
    ${name}: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      providers: [
        ${Name}Service,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<${Name}Service>(${Name}Service);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('returns paginated records in findAll', async () => {
    prismaMock.${name}.findMany.mockResolvedValue([{ ${idField.name}: ${sampleId} }]);
    prismaMock.${name}.count.mockResolvedValue(1);

    const result = await service.findAll(
      {
        page: 1,
        limit: 10,
        sortBy: '${defaultSort}',
        sortOrder: 'desc',
      }${owner ? `,\n      ${sampleOwnerId},\n      Role.USER` : ''},
    );

    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
  });

  it('throws NotFoundException when findOne finds no record', async () => {
    prismaMock.${name}.findFirst.mockResolvedValue(null);

    await expect(
      service.findOne(${missingId}${owner ? `, ${sampleOwnerId}, Role.USER` : ''}),
    ).rejects.toThrow(NotFoundException);
  });
${
  owner
    ? `
  it('forbids accessing another user record for non-ADMIN', async () => {
    prismaMock.${name}.findFirst.mockResolvedValue({
      ${idField.name}: ${sampleId},
      ${owner.name}: ${ownerRecordId},
    });

    await expect(
      service.findOne(${sampleId}, ${otherOwnerId}, Role.USER),
    ).rejects.toThrow(ForbiddenException);
  });
`
    : ''
}});
`;

  const moduleFile = `import { Module } from '@nestjs/common';
import { ${Name}Controller } from './${file}.controller.js';
import { ${Name}Service } from './${file}.service.js';

@Module({
  controllers: [${Name}Controller],
  providers: [${Name}Service],
  exports: [${Name}Service],
})
export class ${Name}Module {}
`;

  return {
    [`dto/${file}.schema.ts`]: schemaFile,
    [`dto/create-${file}.dto.ts`]: createDtoStub,
    [`dto/update-${file}.dto.ts`]: updateDtoStub,
    [`entities/${file}.entity.ts`]: entityStub,
    [`${file}.select.ts`]: select,
    [`${file}.service.ts`]: service,
    [`${file}.service.spec.ts`]: serviceSpec,
    [`${file}.controller.ts`]: controller,
    [`${file}.controller.spec.ts`]: controllerSpec,
    [`${file}.module.ts`]: moduleFile,
  };
}

/* ============ app.module.ts registration ============ */
function insertIntoImportsArray(
  code: string,
  cls: string,
  newline: string,
): string | null {
  const importsMatch = /imports\s*:\s*\[/.exec(code);
  if (!importsMatch) return null;

  const openBracketIdx = importsMatch.index + importsMatch[0].length - 1;
  let depth = 0;
  let closeBracketIdx = -1;

  for (let i = openBracketIdx; i < code.length; i++) {
    const ch = code[i];
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        closeBracketIdx = i;
        break;
      }
    }
  }

  if (closeBracketIdx === -1) return null;

  const beforeClose = code.slice(0, closeBracketIdx);
  const trimmedBefore = beforeClose.trimEnd();
  const trailing = beforeClose.slice(trimmedBefore.length);
  const needsComma = !trimmedBefore.endsWith('[') && !trimmedBefore.endsWith(',');

  return (
    trimmedBefore +
    (needsComma ? ',' : '') +
    newline +
    `    ${cls},` +
    trailing +
    code.slice(closeBracketIdx)
  );
}

function register(Name: string, moduleDir: string): void {
  const appPath = path.join(ROOT, CONFIG.appModule);
  const cls = `${Name}Module`;
  const fail = () =>
    console.warn(`Warning: add ${cls} manually to ${CONFIG.appModule}`);
  if (!fs.existsSync(appPath)) return fail();

  let code = fs.readFileSync(appPath, 'utf8');
  if (new RegExp(`\\b${cls}\\b`).test(code)) return;

  const newline = code.includes('\r\n') ? '\r\n' : '\n';
  let from = path
    .relative(
      path.dirname(appPath),
      path.join(moduleDir, `${kebab(Name)}.module.js`),
    )
    .split(path.sep)
    .join('/');
  if (!from.startsWith('.')) from = `./${from}`;

  const updatedImports = insertIntoImportsArray(code, cls, newline);
  if (!updatedImports) return fail();
  code = updatedImports;

  const importLine = `import { ${cls} } from '${from}';`;
  const importMatches = [...code.matchAll(/^import\b[^;]*;\r?\n/gm)];
  if (importMatches.length > 0) {
    const last = importMatches[importMatches.length - 1];
    const insertAt = (last.index ?? 0) + last[0].length;
    code =
      code.slice(0, insertAt) + importLine + newline + code.slice(insertAt);
  } else {
    code = importLine + newline + code;
  }

  fs.writeFileSync(appPath, code);
  console.log(`Added ${cls} to ${CONFIG.appModule}`);
}

/* ============ MAIN ============ */
async function main(): Promise<void> {
  const input = process.argv[2];
  if (!input) {
    throw new Error('Model name required: npm run generate:module -- Client');
  }

  assertProjectPrerequisites();

  const schema = readSchema(path.join(ROOT, CONFIG.prismaDir));
  const { datamodel } = await getDMMF({ datamodel: schema });
  const model = datamodel.models.find(
    (m) => m.name.toLowerCase() === input.toLowerCase(),
  );
  if (!model) {
    throw new Error(
      `Model '${input}' not found. Available: ${datamodel.models.map((m) => m.name).join(', ')}`,
    );
  }

  if (
    CONFIG.blockedModels.some(
      (blocked) => blocked.toLowerCase() === model.name.toLowerCase(),
    )
  ) {
    throw new Error(
      `Refusing to generate module for '${model.name}'; manage this core model manually.`,
    );
  }

  const moduleDir = path.join(ROOT, CONFIG.modulesDir, kebab(model.name));
  if (fs.existsSync(moduleDir)) {
    throw new Error(`Module already exists: ${moduleDir}`);
  }

  // Build all files in memory first so an error never creates a partial module directory
  const files = build(model, schema, moduleDir);
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(moduleDir, relative);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    console.log(`Created ${path.relative(ROOT, full)}`);
  }

  register(model.name, moduleDir);
}

main().catch((e: unknown) => {
  console.error('Error:', e instanceof Error ? e.message : String(e));
  process.exit(1);
});
