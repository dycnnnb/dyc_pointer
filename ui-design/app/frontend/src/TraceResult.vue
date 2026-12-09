<script setup>
import {computed} from "vue";
import {elapsed, explain, nodeNames, stateNames} from "./labels.js";

const props = defineProps({title: String, entry: Object});
const detail = computed(() => props.entry.first_issue
  ? `${nodeNames[props.entry.first_issue] ?? props.entry.first_issue}：${explain(props.entry.reason)}`
  : explain(props.entry.reason));
</script>

<template>
  <li class="list-row diagnostic-row">
    <div><strong>{{ title }}</strong><small>{{ detail }}</small></div>
    <p :data-flag="entry.status">{{ stateNames[entry.status] }} · {{ elapsed(entry.elapsed_ms) }}</p>
    <details class="node-trace">
      <summary>节点日志 <i class="icon" data-icon="chevron-down" aria-hidden="true"></i></summary>
      <ol>
        <li v-for="(node, index) in entry.nodes" :key="index" :title="node.reason" :data-flag="node.status">
          <span v-if="node.step !== null">步骤 {{ node.step }} · </span>{{ nodeNames[node.node] || node.node }}
          · {{ stateNames[node.status] }} · {{ elapsed(node.elapsed_ms) }}
          <span v-if="node.screen_point"> · ({{ node.screen_point.join(", ") }})</span>
        </li>
      </ol>
    </details>
  </li>
</template>
