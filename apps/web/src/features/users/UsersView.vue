<script setup lang="ts">
import {
  mdiAccountCheckOutline,
  mdiAccountOffOutline,
  mdiAccountPlusOutline,
  mdiAlertCircleOutline,
  mdiCancel,
  mdiCheckCircleOutline,
  mdiClose,
  mdiFilterVariant,
  mdiKeyVariant,
  mdiMagnify,
  mdiPencilOutline,
  mdiRefresh,
  mdiShieldCheckOutline,
} from '@mdi/js';
import {
  type CreateUserPayload,
  type UpdateUserPayload,
  type UserListItemDto,
  UserRole,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ROLE_META } from '@/config/navigation';
import { ApiError } from '@/services/api-client';
import {
  createUserApi,
  listUsersApi,
  resetUserPasswordApi,
  updateUserApi,
  updateUserStatusApi,
} from '@/services/users.api';
import { useAuthStore } from '@/stores/auth.store';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import ResetPasswordDialog from './ResetPasswordDialog.vue';
import UserFormDialog from './UserFormDialog.vue';

const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();
const { mdAndUp, xs } = useDisplay();

const page = ref(1);
const limit = ref(20);
const search = ref('');
const roleFilter = ref<UserRole | ''>('');
const statusFilter = ref<'all' | 'true' | 'false'>('all');
const mobileFiltersOpen = ref(false);

const activeFiltersCount = computed(() => {
  let count = 0;
  if (roleFilter.value) count += 1;
  if (statusFilter.value !== 'all') count += 1;
  return count;
});

watch(mobileFiltersOpen, (open) => {
  uiStore.setScrollLock('users-mobile-filters', open);
});

// Dialog states
const formDialogOpen = ref(false);
const editingUser = ref<UserListItemDto | null>(null);
const formError = ref<string | null>(null);

const resetDialogOpen = ref(false);
const resetTargetUser = ref<UserListItemDto | null>(null);
const resetError = ref<string | null>(null);

const statusDialogOpen = ref(false);
const statusTargetUser = ref<UserListItemDto | null>(null);

watch(
  () => statusDialogOpen.value && xs.value,
  (locked) => {
    uiStore.setScrollLock('users-status-dialog', locked);
  },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('users-mobile-filters', false);
  uiStore.setScrollLock('users-status-dialog', false);
});

const roleFilterItems = [
  { title: 'Todos os perfis', value: '' },
  { title: ROLE_META[UserRole.GESTOR].label, value: UserRole.GESTOR },
  { title: ROLE_META[UserRole.VENDEDOR].label, value: UserRole.VENDEDOR },
  { title: ROLE_META[UserRole.INSTALADOR].label, value: UserRole.INSTALADOR },
  { title: ROLE_META[UserRole.CONSULTOR].label, value: UserRole.CONSULTOR },
];

const statusFilterItems = [
  { title: 'Todos os status', value: 'all' },
  { title: 'Somente Ativos', value: 'true' },
  { title: 'Somente Inativos', value: 'false' },
];

const queryParams = computed(() => ({
  page: page.value,
  limit: limit.value,
  search: search.value,
  role: roleFilter.value,
  isActive: statusFilter.value,
  storeId: scopeStore.activeStoreIdFilter,
  brandId: scopeStore.activeBrandIdFilter,
}));

// Reseta paginacao ao mudar filtros ou escopo global
watch(
  [
    search,
    roleFilter,
    statusFilter,
    () => scopeStore.activeStoreIdFilter,
    () => scopeStore.activeBrandIdFilter,
  ],
  () => {
    page.value = 1;
  },
);

const { data, isLoading, isError, error, refetch } = useQuery({
  queryKey: ['users', queryParams],
  queryFn: () => listUsersApi(queryParams.value),
});

const createMutation = useMutation({
  mutationFn: (payload: CreateUserPayload) => createUserApi(payload),
  onSuccess: async () => {
    formDialogOpen.value = false;
    formError.value = null;
    uiStore.notify('Colaborador cadastrado com sucesso.', 'success');
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao criar colaborador.';
  },
});

const updateMutation = useMutation({
  mutationFn: ({ id, payload }: { id: string; payload: UpdateUserPayload }) =>
    updateUserApi(id, payload),
  onSuccess: async () => {
    formDialogOpen.value = false;
    formError.value = null;
    uiStore.notify('Permissoes e dados do colaborador atualizados.', 'success');
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao atualizar colaborador.';
  },
});

const statusMutation = useMutation({
  mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
    updateUserStatusApi(id, { isActive }),
  onSuccess: async (updated) => {
    statusDialogOpen.value = false;
    statusTargetUser.value = null;
    uiStore.notify(
      updated.isActive
        ? `Colaborador ${updated.fullName} reativado.`
        : `Colaborador ${updated.fullName} desativado logicamente e sessoes revogadas.`,
      updated.isActive ? 'success' : 'warning',
    );
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  },
  onError: (err: unknown) => {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Nao foi possivel alterar o status.',
      'error',
    );
  },
});

const resetPasswordMutation = useMutation({
  mutationFn: ({ id, newPassword }: { id: string; newPassword: string }) =>
    resetUserPasswordApi(id, { newPassword }),
  onSuccess: async (updated) => {
    resetDialogOpen.value = false;
    resetTargetUser.value = null;
    resetError.value = null;
    uiStore.notify(
      `Senha de ${updated.fullName} redefinida. Troca obrigatoria ativada no proximo login.`,
      'success',
    );
    await queryClient.invalidateQueries({ queryKey: ['users'] });
  },
  onError: (err: unknown) => {
    resetError.value = err instanceof ApiError ? err.detail : 'Erro ao redefinir senha.';
  },
});

function openCreateDialog(): void {
  editingUser.value = null;
  formError.value = null;
  formDialogOpen.value = true;
}

function openEditDialog(user: UserListItemDto): void {
  editingUser.value = user;
  formError.value = null;
  formDialogOpen.value = true;
}

function openResetDialog(user: UserListItemDto): void {
  resetTargetUser.value = user;
  resetError.value = null;
  resetDialogOpen.value = true;
}

function openStatusDialog(user: UserListItemDto): void {
  statusTargetUser.value = user;
  statusDialogOpen.value = true;
}

function confirmStatusToggle(): void {
  if (!statusTargetUser.value) return;
  statusMutation.mutate({
    id: statusTargetUser.value.id,
    isActive: !statusTargetUser.value.isActive,
  });
}

function formatDate(iso: string | null): string {
  if (!iso) return 'Nunca acessou';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}
</script>

<template>
  <section aria-labelledby="users-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-6">
      <div>
        <h1 id="users-heading" class="text-h5 font-weight-bold mb-1">Usuarios &amp; Permissoes</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Gestao de perfis RBAC, escopo multi-loja N:N, redefinicao de senha e ativacao logica.
        </p>
      </div>

      <v-btn
        color="primary"
        :prepend-icon="mdiAccountPlusOutline"
        class="potenza-touch-target"
        @click="openCreateDialog"
      >
        Novo Colaborador
      </v-btn>
    </div>

    <!-- Filtros server-side -->
    <v-card v-if="mdAndUp" class="pa-4 mb-5">
      <v-row dense align="center">
        <v-col cols="12" md="5">
          <v-text-field
            v-model="search"
            label="Buscar por nome, e-mail ou CPF"
            :prepend-inner-icon="mdiMagnify"
            density="compact"
            hide-details
            clearable
          />
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <v-select
            v-model="roleFilter"
            :items="roleFilterItems"
            label="Perfil"
            density="compact"
            hide-details
          />
        </v-col>

        <v-col cols="12" sm="6" md="3">
          <v-select
            v-model="statusFilter"
            :items="statusFilterItems"
            label="Status"
            density="compact"
            hide-details
          />
        </v-col>

        <v-col cols="12" md="1" class="d-flex justify-end">
          <v-btn
            :icon="mdiRefresh"
            variant="outlined"
            color="secondary"
            :loading="isLoading"
            aria-label="Atualizar lista de usuarios"
            class="potenza-touch-target"
            @click="() => refetch()"
          />
        </v-col>
      </v-row>
    </v-card>

    <div v-else class="d-flex align-center ga-2 mb-4">
      <v-text-field
        v-model="search"
        label="Buscar colaborador, e-mail ou CPF"
        :prepend-inner-icon="mdiMagnify"
        density="compact"
        hide-details
        clearable
        class="flex-grow-1"
      />
      <v-btn
        variant="outlined"
        color="secondary"
        :prepend-icon="mdiFilterVariant"
        class="potenza-touch-target text-none"
        @click="mobileFiltersOpen = true"
      >
        Filtros
        <v-chip
          v-if="activeFiltersCount > 0"
          size="x-small"
          color="primary"
          variant="flat"
          class="ml-1 tabular-nums font-weight-bold"
        >
          {{ activeFiltersCount }}
        </v-chip>
      </v-btn>
    </div>

    <!-- Estado de erro -->
    <v-alert
      v-if="isError"
      type="error"
      variant="tonal"
      :icon="mdiAlertCircleOutline"
      class="mb-4"
      role="alert"
    >
      {{
        error instanceof ApiError
          ? error.detail
          : 'Nao foi possivel carregar a lista de colaboradores.'
      }}
    </v-alert>

    <!-- Tabela paginada server-side -->
    <v-card>
      <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" />

      <!-- Mobile (< 960px): Cards estruturados -->
      <div v-if="!mdAndUp" class="pa-3">
        <div
          v-if="!isLoading && (data?.data.length ?? 0) === 0"
          class="py-8 text-center text-body-2 text-medium-emphasis"
        >
          Nenhum colaborador encontrado com os filtros aplicados.
        </div>
        <div v-else class="d-flex flex-column ga-3">
          <article v-for="item in data?.data ?? []" :key="item.id" class="potenza-card pa-4">
            <div class="d-flex align-start justify-space-between ga-2 mb-2">
              <div class="min-w-0">
                <div class="text-subtitle-2 font-weight-bold">{{ item.fullName }}</div>
                <div class="text-caption text-medium-emphasis text-truncate">
                  {{ item.email }}
                </div>
                <div class="text-caption text-medium-emphasis tabular-nums">
                  CPF {{ item.cpfMasked }}
                </div>
              </div>
              <v-chip
                size="x-small"
                :color="item.isActive ? 'success' : 'error'"
                :prepend-icon="item.isActive ? mdiCheckCircleOutline : mdiCancel"
                variant="tonal"
              >
                {{ item.isActive ? 'Ativo' : 'Inativo' }}
              </v-chip>
            </div>

            <div class="d-flex flex-wrap ga-2 mb-2">
              <v-chip
                size="x-small"
                :color="ROLE_META[item.role].color"
                :prepend-icon="ROLE_META[item.role].icon"
                variant="tonal"
                class="font-weight-semibold"
              >
                {{ ROLE_META[item.role].label }}
              </v-chip>
              <v-chip
                v-if="item.allStores"
                size="x-small"
                color="primary"
                variant="outlined"
                :prepend-icon="mdiShieldCheckOutline"
              >
                Todas as 16 Lojas
              </v-chip>
              <v-chip v-else size="x-small" variant="outlined" color="secondary">
                {{ item.stores.length }} loja(s)
              </v-chip>
            </div>

            <div class="text-caption text-medium-emphasis tabular-nums mb-3">
              Ultimo acesso: {{ formatDate(item.lastLoginAt) }}
              <span
                v-if="item.mustChangePassword && item.isActive"
                class="text-warning font-weight-medium ml-1"
              >
                · Troca de senha pendente
              </span>
            </div>

            <div class="d-flex flex-wrap ga-2 pt-2 border-t">
              <v-btn
                variant="outlined"
                color="secondary"
                size="small"
                :prepend-icon="mdiPencilOutline"
                class="flex-grow-1 potenza-touch-target text-none"
                @click="openEditDialog(item)"
              >
                Editar
              </v-btn>
              <v-btn
                variant="outlined"
                color="secondary"
                size="small"
                :prepend-icon="mdiKeyVariant"
                class="potenza-touch-target text-none"
                @click="openResetDialog(item)"
              >
                Senha
              </v-btn>
              <v-btn
                variant="outlined"
                :color="item.isActive ? 'error' : 'success'"
                size="small"
                :prepend-icon="item.isActive ? mdiAccountOffOutline : mdiAccountCheckOutline"
                :disabled="item.id === authStore.user?.id && item.isActive"
                class="potenza-touch-target text-none"
                @click="openStatusDialog(item)"
              >
                {{ item.isActive ? 'Desativar' : 'Reativar' }}
              </v-btn>
            </div>
          </article>
        </div>
      </div>

      <div v-else class="table-responsive">
        <v-table density="comfortable">
          <thead>
            <tr>
              <th scope="col" class="text-left">Colaborador</th>
              <th scope="col" class="text-left">Perfil</th>
              <th scope="col" class="text-left">Escopo de Lojas</th>
              <th scope="col" class="text-left">Status</th>
              <th scope="col" class="text-left">Ultimo Acesso</th>
              <th scope="col" class="text-right">Acoes</th>
            </tr>
          </thead>

          <tbody>
            <tr v-if="!isLoading && (data?.data.length ?? 0) === 0">
              <td colspan="6" class="text-center py-8 text-body-2 text-medium-emphasis">
                Nenhum colaborador encontrado com os filtros aplicados.
              </td>
            </tr>

            <tr v-for="item in data?.data ?? []" :key="item.id">
              <td class="py-3">
                <div class="text-body-2 font-weight-semibold">{{ item.fullName }}</div>
                <div class="text-caption text-medium-emphasis">
                  {{ item.email }} · CPF {{ item.cpfMasked }}
                </div>
              </td>

              <td>
                <v-chip
                  size="small"
                  :color="ROLE_META[item.role].color"
                  :prepend-icon="ROLE_META[item.role].icon"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ ROLE_META[item.role].label }}
                </v-chip>
              </td>

              <td>
                <v-chip
                  v-if="item.allStores"
                  size="small"
                  color="primary"
                  variant="outlined"
                  :prepend-icon="mdiShieldCheckOutline"
                >
                  Todas as 16 Lojas
                </v-chip>
                <div v-else class="d-flex flex-wrap ga-1">
                  <v-chip
                    v-for="store in item.stores.slice(0, 3)"
                    :key="store.id"
                    size="x-small"
                    variant="outlined"
                    color="secondary"
                  >
                    {{ store.name }}
                  </v-chip>
                  <v-chip
                    v-if="item.stores.length > 3"
                    size="x-small"
                    variant="tonal"
                    color="secondary"
                    class="tabular-nums"
                  >
                    +{{ item.stores.length - 3 }}
                  </v-chip>
                </div>
              </td>

              <td>
                <div class="d-flex flex-column align-start ga-1">
                  <v-chip
                    size="small"
                    :color="item.isActive ? 'success' : 'error'"
                    :prepend-icon="item.isActive ? mdiCheckCircleOutline : mdiCancel"
                    variant="tonal"
                    class="font-weight-semibold"
                  >
                    {{ item.isActive ? 'Ativo' : 'Inativo' }}
                  </v-chip>
                  <span
                    v-if="item.mustChangePassword && item.isActive"
                    class="text-caption text-warning font-weight-medium"
                  >
                    Troca de senha pendente
                  </span>
                </div>
              </td>

              <td class="text-caption text-medium-emphasis tabular-nums">
                {{ formatDate(item.lastLoginAt) }}
              </td>

              <td class="text-right">
                <div class="d-inline-flex align-center ga-1">
                  <v-btn
                    :icon="mdiPencilOutline"
                    size="small"
                    variant="text"
                    color="secondary"
                    :aria-label="`Editar ${item.fullName}`"
                    class="potenza-touch-target"
                    @click="openEditDialog(item)"
                  />
                  <v-btn
                    :icon="mdiKeyVariant"
                    size="small"
                    variant="text"
                    color="secondary"
                    :aria-label="`Redefinir senha de ${item.fullName}`"
                    class="potenza-touch-target"
                    @click="openResetDialog(item)"
                  />
                  <v-btn
                    :icon="item.isActive ? mdiAccountOffOutline : mdiAccountCheckOutline"
                    size="small"
                    variant="text"
                    :color="item.isActive ? 'error' : 'success'"
                    :disabled="item.id === authStore.user?.id && item.isActive"
                    :aria-label="
                      item.isActive ? `Desativar ${item.fullName}` : `Reativar ${item.fullName}`
                    "
                    class="potenza-touch-target"
                    @click="openStatusDialog(item)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </v-table>
      </div>

      <v-divider />

      <div class="d-flex flex-wrap align-center justify-space-between ga-3 px-4 py-3">
        <span class="text-caption text-medium-emphasis tabular-nums">
          Total: <strong>{{ data?.meta.total ?? 0 }}</strong> colaborador(es) · Pagina
          {{ data?.meta.page ?? 1 }} de {{ data?.meta.totalPages ?? 1 }}
        </span>

        <v-pagination
          v-model="page"
          :length="data?.meta.totalPages ?? 1"
          :total-visible="5"
          density="compact"
          active-color="primary"
        />
      </div>
    </v-card>

    <!-- Modal Criar / Editar Colaborador -->
    <UserFormDialog
      v-model="formDialogOpen"
      :user="editingUser"
      :brands="scopeStore.brands"
      :actor-all-stores="Boolean(authStore.user?.allStores)"
      :saving="createMutation.isPending.value || updateMutation.isPending.value"
      :error-message="formError"
      @create="(payload) => createMutation.mutate(payload)"
      @update="(id, payload) => updateMutation.mutate({ id, payload })"
    />

    <!-- Modal Reset de Senha -->
    <ResetPasswordDialog
      v-model="resetDialogOpen"
      :user="resetTargetUser"
      :saving="resetPasswordMutation.isPending.value"
      :error-message="resetError"
      @confirm="(id, newPassword) => resetPasswordMutation.mutate({ id, newPassword })"
    />

    <!-- Confirmacao de Ativacao / Desativacao Logica -->
    <v-dialog
      v-model="statusDialogOpen"
      :fullscreen="xs"
      max-width="440"
      aria-labelledby="status-dialog-title"
    >
      <v-card class="pa-6">
        <h2 id="status-dialog-title" class="text-h6 font-weight-bold mb-2">
          {{
            statusTargetUser?.isActive
              ? 'Desativar Colaborador Logicamente'
              : 'Reativar Colaborador'
          }}
        </h2>
        <p class="text-body-2 text-medium-emphasis mb-5">
          <template v-if="statusTargetUser?.isActive">
            O colaborador <strong>{{ statusTargetUser?.fullName }}</strong> tera o acesso bloqueado
            imediatamente e todas as suas sessoes serao revogadas. O historico e a trilha de
            auditoria serao preservados integralmente (zero exclusao fisica).
          </template>
          <template v-else>
            Deseja reativar o acesso corporativo de
            <strong>{{ statusTargetUser?.fullName }}</strong>?
          </template>
        </p>

        <div class="d-flex justify-end ga-2">
          <v-btn
            variant="outlined"
            color="secondary"
            :disabled="statusMutation.isPending.value"
            @click="statusDialogOpen = false"
          >
            Cancelar
          </v-btn>
          <v-btn
            :color="statusTargetUser?.isActive ? 'error' : 'success'"
            :loading="statusMutation.isPending.value"
            class="potenza-touch-target"
            @click="confirmStatusToggle"
          >
            {{ statusTargetUser?.isActive ? 'Confirmar Desativacao' : 'Confirmar Reativacao' }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Bottom Sheet Mobile de Filtros -->
    <v-dialog
      v-model="mobileFiltersOpen"
      transition="dialog-bottom-transition"
      content-class="align-self-end ma-0 w-100"
      max-width="600"
      aria-labelledby="users-mobile-filters-title"
    >
      <v-card class="potenza-bottom-sheet-card">
        <div class="d-flex align-center justify-space-between px-5 py-4 border-b">
          <h2 id="users-mobile-filters-title" class="text-subtitle-1 font-weight-bold mb-0">
            Filtrar Colaboradores
          </h2>
          <v-btn
            :icon="mdiClose"
            variant="text"
            size="small"
            aria-label="Fechar filtros"
            class="potenza-touch-target"
            @click="mobileFiltersOpen = false"
          />
        </div>
        <div class="pa-5 d-flex flex-column ga-3">
          <v-select
            v-model="roleFilter"
            :items="roleFilterItems"
            label="Perfil"
            density="comfortable"
            hide-details
          />
          <v-select
            v-model="statusFilter"
            :items="statusFilterItems"
            label="Status"
            density="comfortable"
            hide-details
          />
        </div>
        <div class="d-flex ga-2 px-5 pb-5">
          <v-btn
            variant="outlined"
            color="secondary"
            class="flex-grow-1 potenza-touch-target text-none"
            @click="
              roleFilter = '';
              statusFilter = 'all';
            "
          >
            Limpar
          </v-btn>
          <v-btn
            color="primary"
            class="flex-grow-1 potenza-touch-target text-none"
            @click="mobileFiltersOpen = false"
          >
            Aplicar
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.table-responsive {
  width: 100%;
  overflow-x: auto;
}
</style>
