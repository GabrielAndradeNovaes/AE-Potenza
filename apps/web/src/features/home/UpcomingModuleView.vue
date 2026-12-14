<script setup lang="ts">
import { mdiArrowLeft, mdiClockOutline } from '@mdi/js';
import { computed } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();
const moduleTitle = computed(() => String(route.meta.title ?? 'Modulo em Implantacao'));
const targetSprint = computed(() => String(route.meta.sprint ?? 'Proxima Sprint'));
</script>

<template>
  <section class="d-flex justify-center py-8" aria-labelledby="upcoming-heading">
    <v-card max-width="560" class="pa-8 text-center w-100">
      <v-avatar color="info" variant="tonal" size="52" rounded="lg" class="mb-4">
        <v-icon :icon="mdiClockOutline" size="26" aria-hidden="true" />
      </v-avatar>
      <h1 id="upcoming-heading" class="text-h6 font-weight-bold mb-2">{{ moduleTitle }}</h1>
      <p class="text-body-2 text-medium-emphasis mb-5">
        Esta area ja esta protegida por RBAC e escopo multi-loja e sera ativada na
        <strong>{{ targetSprint }}</strong> conforme o roadmap aprovado.
      </p>
      <v-btn to="/" color="primary" :prepend-icon="mdiArrowLeft">Voltar para Visao Geral</v-btn>
    </v-card>
  </section>
</template>
