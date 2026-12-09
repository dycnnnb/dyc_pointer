import { createElementVNode as _createElementVNode, renderSlot as _renderSlot, normalizeClass as _normalizeClass, openBlock as _openBlock, createElementBlock as _createElementBlock } from "/vue/runtime.js"

const _hoisted_1 = ["aria-busy"]
const _hoisted_2 = { class: "realism-face" }
const _hoisted_3 = ["data-icon"]


export default {
  __name: 'RealismButton',
  props: {
  icon: {type: String, required: true},
  busy: Boolean,
  primary: Boolean,
},
  setup(__props) {



return (_ctx, _cache) => {
  return (_openBlock(), _createElementBlock("button", {
    class: _normalizeClass(["realism-button", { 'realism-primary': __props.primary }]),
    "aria-busy": __props.busy || undefined
  }, [
    _createElementVNode("span", _hoisted_2, [
      _createElementVNode("i", {
        class: "icon",
        "data-icon": __props.icon,
        "aria-hidden": "true"
      }, null, 8 /* PROPS */, _hoisted_3),
      _renderSlot(_ctx.$slots, "default")
    ])
  ], 10 /* CLASS, PROPS */, _hoisted_1))
}
}

}