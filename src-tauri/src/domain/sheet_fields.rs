//! Valores de los campos de una ficha (personaje o mundo).
//!
//! Qué campos tiene cada rol o categoría lo decide la plantilla de la interfaz;
//! aquí solo se guardan valores por id de campo. Un campo que no esté en la
//! plantilla actual (p. ej. tras cambiar de rol) se conserva igual.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::bible::clamp_text;

const MAX_FIELDS: usize = 200;
const MAX_FIELD_ID_CHARS: usize = 64;
const MAX_LIST_ITEMS: usize = 200;
const MAX_AXES: usize = 12;
const SCALE_MIN: u8 = 1;
const SCALE_MAX: u8 = 5;

/// Id de campo → valor. Ordenado para que el JSON no cambie sin motivo.
pub type SheetFields = BTreeMap<String, FieldValue>;

/// Referencia a otro elemento de la biblia.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NodeRef {
    pub node_id: String,
}

/// Un atributo al empezar y al terminar la historia (1–5).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaleValue {
    pub from: u8,
    pub to: u8,
    /// Qué provoca el cambio.
    #[serde(default)]
    pub why: String,
}

/// La forma del JSON distingue el tipo: texto, lista, referencia o escala.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum FieldValue {
    Text(String),
    List(Vec<String>),
    Ref(NodeRef),
    Scale(BTreeMap<String, ScaleValue>),
}

/// Valores listos para guardar: sin vacíos, sin referencias rotas y con
/// tamaños razonables. Los espacios se respetan: el usuario puede estar
/// escribiendo.
pub fn clean_fields(fields: SheetFields, is_target: impl Fn(&str) -> bool) -> SheetFields {
    fields
        .into_iter()
        .filter(|(id, _)| !id.is_empty() && id.chars().count() <= MAX_FIELD_ID_CHARS)
        .filter_map(|(id, value)| clean_value(value, &is_target).map(|value| (id, value)))
        .take(MAX_FIELDS)
        .collect()
}

fn clean_value(value: FieldValue, is_target: &impl Fn(&str) -> bool) -> Option<FieldValue> {
    match value {
        FieldValue::Text(text) => (!text.is_empty()).then(|| FieldValue::Text(clamp_text(text))),
        FieldValue::List(items) => {
            let items: Vec<String> = items
                .into_iter()
                .take(MAX_LIST_ITEMS)
                .map(clamp_text)
                .collect();
            items
                .iter()
                .any(|item| !item.is_empty())
                .then_some(FieldValue::List(items))
        }
        FieldValue::Ref(target) => is_target(&target.node_id).then_some(FieldValue::Ref(target)),
        FieldValue::Scale(axes) => {
            let axes: BTreeMap<String, ScaleValue> = axes
                .into_iter()
                .take(MAX_AXES)
                .map(|(axis, value)| {
                    let value = ScaleValue {
                        from: value.from.clamp(SCALE_MIN, SCALE_MAX),
                        to: value.to.clamp(SCALE_MIN, SCALE_MAX),
                        why: clamp_text(value.why),
                    };
                    (axis, value)
                })
                .collect();
            (!axes.is_empty()).then_some(FieldValue::Scale(axes))
        }
    }
}

/// Quita las referencias a nodos que ya no existen.
pub fn prune_refs(fields: &mut SheetFields, is_target: impl Fn(&str) -> bool) {
    fields.retain(|_, value| match value {
        FieldValue::Ref(target) => is_target(&target.node_id),
        _ => true,
    });
}

/// Incorpora los textos sueltos del formato 1 (`goal`, `arc`...) como campos.
/// Un campo ya presente gana: nunca se pisa lo nuevo con lo antiguo.
pub(super) fn absorb_legacy<const N: usize>(
    fields: &mut SheetFields,
    legacy: [(&str, Option<String>); N],
) {
    for (id, text) in legacy {
        if let Some(text) = text.filter(|text| !text.is_empty()) {
            fields
                .entry(id.to_string())
                .or_insert(FieldValue::Text(text));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::bible::MAX_FIELD_CHARS;

    fn clean(json: &str) -> SheetFields {
        clean_fields(serde_json::from_str(json).unwrap(), |id| id == "ana")
    }

    #[test]
    fn every_kind_of_value_round_trips() {
        let json = r#"{"goal":"Volver","hooks":["Una","Dos"],"leader":{"nodeId":"ana"},"stats":{"Mente":{"from":2,"to":4,"why":"Aprende"}}}"#;
        let fields = clean(json);
        assert_eq!(serde_json::to_string(&fields).unwrap(), json);
    }

    #[test]
    fn empty_values_are_not_stored() {
        assert!(clean(r#"{"a":"","b":[],"c":["",""],"d":{}}"#).is_empty());
    }

    #[test]
    fn a_line_being_typed_is_kept() {
        let fields = clean(r#"{"hooks":["Una",""],"goal":"Volver "}"#);
        assert_eq!(
            fields["hooks"],
            FieldValue::List(vec!["Una".into(), String::new()])
        );
        assert_eq!(fields["goal"], FieldValue::Text("Volver ".into()));
    }

    #[test]
    fn references_to_missing_nodes_are_dropped() {
        assert!(clean(r#"{"leader":{"nodeId":"fantasma"}}"#).is_empty());
    }

    #[test]
    fn scales_stay_between_one_and_five() {
        let fields = clean(r#"{"stats":{"Mente":{"from":0,"to":9}}}"#);
        let FieldValue::Scale(axes) = &fields["stats"] else {
            panic!()
        };
        assert_eq!((axes["Mente"].from, axes["Mente"].to), (1, 5));
    }

    #[test]
    fn oversized_text_is_cut() {
        let long = "a".repeat(MAX_FIELD_CHARS + 5);
        let fields = clean(&format!(r#"{{"goal":"{long}"}}"#));
        assert_eq!(
            fields["goal"],
            FieldValue::Text("a".repeat(MAX_FIELD_CHARS))
        );
    }
}
