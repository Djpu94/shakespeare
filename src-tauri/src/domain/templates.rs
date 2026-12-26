//! Plantillas de ficha cambiadas por el autor: qué campos enseña un rol o una
//! categoría, y las definiciones de los campos propios o renombrados.
//!
//! Las de serie viven en la interfaz; aquí solo se guarda lo que se aparta de
//! ellas. Quitar un campo de una plantilla nunca toca los valores de las fichas.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

use super::bible::{CharacterRole, SheetType, WorldCategory};
use super::binder::is_safe_id;
use super::error::DomainError;

/// Los campos inventados por el autor; los demás ids son de serie.
pub const CUSTOM_PREFIX: &str = "custom-";
/// Más campos de entrada convierten la ficha en un formulario que rellenar.
const MAX_ALWAYS: usize = 5;
const MAX_FIELDS: usize = 200;
const MAX_LABEL_CHARS: usize = 60;
const MAX_HINT_CHARS: usize = 160;
const MAX_OPTIONS: usize = 30;
const MAX_AXES: usize = 12;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FieldKind {
    List,
    Option,
    Scale,
    Ref,
    /// Fecha de la historia: texto corto, porque cada mundo tiene su calendario.
    Date,
    /// También cualquier tipo que esta versión no conozca.
    #[default]
    #[serde(other)]
    Text,
}

/// A qué fichas puede enlazar un campo de referencia.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RefTarget {
    Characters,
    World,
    #[serde(other)]
    Any,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldDef {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub kind: FieldKind,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub hint: String,
    /// Solo `option`: entre qué se elige.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
    /// Solo `scale`: qué se mide; vacío, los atributos de serie.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub axes: Vec<String>,
    /// Solo `ref`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<RefTarget>,
}

impl FieldDef {
    fn cleaned(self) -> Result<Self, DomainError> {
        let label = clip(&self.label, MAX_LABEL_CHARS);
        if !is_safe_id(&self.id) || label.is_empty() {
            return Err(DomainError::InvalidName(
                "cada campo necesita un nombre".into(),
            ));
        }
        let only = |kind, list, max| {
            if self.kind == kind {
                clean_words(list, max)
            } else {
                Vec::new()
            }
        };
        let options = only(FieldKind::Option, self.options, MAX_OPTIONS);
        let axes = only(FieldKind::Scale, self.axes, MAX_AXES);
        if self.kind == FieldKind::Option && options.len() < 2 {
            return Err(DomainError::InvalidName(format!(
                "«{label}» necesita al menos dos opciones"
            )));
        }
        Ok(Self {
            hint: clip(&self.hint, MAX_HINT_CHARS),
            to: self.to.filter(|_| self.kind == FieldKind::Ref),
            label,
            options,
            axes,
            ..self
        })
    }
}

fn clip(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

fn clean_words(words: Vec<String>, max: usize) -> Vec<String> {
    let mut seen = HashSet::new();
    words
        .iter()
        .map(|word| clip(word, MAX_LABEL_CHARS))
        .filter(|word| !word.is_empty() && seen.insert(word.clone()))
        .take(max)
        .collect()
}

/// Campos de un tipo de ficha, por id y en orden.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SheetTemplate {
    /// Visibles aunque estén vacíos.
    pub always: Vec<String>,
    /// Se ofrecen en «Añadir campo».
    pub suggested: Vec<String>,
}

impl SheetTemplate {
    fn cleaned(self) -> Result<Self, DomainError> {
        let mut seen = HashSet::new();
        let mut unique = |ids: Vec<String>| -> Vec<String> {
            ids.into_iter()
                .filter(|id| is_safe_id(id) && seen.insert(id.clone()))
                .take(MAX_FIELDS)
                .collect()
        };
        let always = unique(self.always);
        let suggested = unique(self.suggested);
        if always.len() > MAX_ALWAYS {
            return Err(DomainError::InvalidName(format!(
                "como mucho {MAX_ALWAYS} campos pueden verse siempre"
            )));
        }
        Ok(Self { always, suggested })
    }

    pub fn ids(&self) -> impl Iterator<Item = &String> {
        self.always.iter().chain(&self.suggested)
    }
}

/// Lo que el autor ha cambiado; un tipo que falte usa su plantilla de serie.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SheetTemplates {
    pub fields: Vec<FieldDef>,
    pub characters: BTreeMap<CharacterRole, SheetTemplate>,
    pub world: BTreeMap<WorldCategory, SheetTemplate>,
}

impl SheetTemplates {
    pub fn get(&self, sheet_type: SheetType) -> Option<&SheetTemplate> {
        match sheet_type {
            SheetType::Character(role) => self.characters.get(&role),
            SheetType::World(category) => self.world.get(&category),
        }
    }

    /// Cambia los campos de un tipo (`None`: los de serie) y añade o renombra
    /// `fields`. Si algo no es válido no cambia nada.
    pub fn set(
        &mut self,
        sheet_type: SheetType,
        template: Option<SheetTemplate>,
        fields: Vec<FieldDef>,
    ) -> Result<(), DomainError> {
        let template = template.map(SheetTemplate::cleaned).transpose()?;
        let fields = fields
            .into_iter()
            .map(FieldDef::cleaned)
            .collect::<Result<Vec<_>, _>>()?;
        for def in fields {
            match self.fields.iter_mut().find(|f| f.id == def.id) {
                Some(existing) => *existing = def,
                None => self.fields.push(def),
            }
        }
        match (sheet_type, template) {
            (SheetType::Character(role), Some(t)) => {
                self.characters.insert(role, t);
            }
            (SheetType::Character(role), None) => {
                self.characters.remove(&role);
            }
            (SheetType::World(category), Some(t)) => {
                self.world.insert(category, t);
            }
            (SheetType::World(category), None) => {
                self.world.remove(&category);
            }
        }
        Ok(())
    }

    /// Trae de otro libro los campos de `types` y las definiciones de los campos
    /// propios que usan las fichas copiadas. Lo ya definido aquí no cambia.
    pub fn import(
        &mut self,
        source: &Self,
        types: &[SheetType],
        in_sheets: impl Fn(&str) -> bool,
    ) -> Result<(), DomainError> {
        let mut needed = HashSet::new();
        for &sheet_type in types {
            if let Some(template) = source.get(sheet_type) {
                needed.extend(template.ids().cloned());
                self.set(sheet_type, Some(template.clone()), Vec::new())?;
            }
        }
        for def in &source.fields {
            let wanted = needed.contains(&def.id)
                || (def.id.starts_with(CUSTOM_PREFIX) && in_sheets(&def.id));
            if wanted && !self.fields.iter().any(|f| f.id == def.id) {
                self.fields.push(def.clone().cleaned()?);
            }
        }
        Ok(())
    }

    /// Olvida los campos propios que no están en ninguna plantilla ni ficha.
    pub fn prune(&mut self, in_sheets: impl Fn(&str) -> bool) {
        let used: HashSet<&String> = self
            .characters
            .values()
            .chain(self.world.values())
            .flat_map(SheetTemplate::ids)
            .collect();
        self.fields.retain(|def| {
            !def.id.starts_with(CUSTOM_PREFIX) || used.contains(&def.id) || in_sheets(&def.id)
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ANTAGONIST: SheetType = SheetType::Character(CharacterRole::Antagonist);

    fn field(id: &str, label: &str, kind: FieldKind) -> FieldDef {
        FieldDef {
            id: id.into(),
            label: label.into(),
            kind,
            ..FieldDef::default()
        }
    }

    fn template(always: &[&str], suggested: &[&str]) -> SheetTemplate {
        let ids = |list: &[&str]| list.iter().map(|id| id.to_string()).collect();
        SheetTemplate {
            always: ids(always),
            suggested: ids(suggested),
        }
    }

    #[test]
    fn a_type_gets_its_own_fields_and_goes_back_to_the_built_in_ones() {
        let mut state = SheetTemplates::default();
        let debt = field("custom-1", "  Deuda ", FieldKind::Text);
        // Repetido en las dos listas: gana «siempre».
        let fields = template(&["goal", "custom-1", "goal"], &["custom-1", "voice"]);
        state.set(ANTAGONIST, Some(fields), vec![debt]).unwrap();
        assert_eq!(
            serde_json::to_value(&state).unwrap(),
            serde_json::json!({
                "fields": [{ "id": "custom-1", "label": "Deuda", "kind": "text" }],
                "characters": { "antagonist": { "always": ["goal", "custom-1"], "suggested": ["voice"] } },
                "world": {}
            })
        );
        state.set(ANTAGONIST, None, vec![]).unwrap();
        assert!(state.characters.is_empty());
        assert_eq!(state.fields.len(), 1);
    }

    #[test]
    fn a_saved_field_is_renamed_in_place() {
        let mut state = SheetTemplates::default();
        for label in ["Deuda", "Lo que debe"] {
            let def = field("custom-1", label, FieldKind::Text);
            state
                .set(ANTAGONIST, Some(template(&["custom-1"], &[])), vec![def])
                .unwrap();
        }
        assert_eq!(state.fields.len(), 1);
        assert_eq!(state.fields[0].label, "Lo que debe");
    }

    #[test]
    fn options_and_axes_belong_to_their_kind() {
        let words = |list: &[&str]| list.iter().map(|w| w.to_string()).collect::<Vec<_>>();
        let raw = FieldDef {
            options: words(&[" Norte ", "", "Sur", "Norte"]),
            axes: words(&["Magia"]),
            ..field("custom-1", "Bando", FieldKind::Option)
        };
        let clean = raw.clone().cleaned().unwrap();
        assert_eq!(clean.options, ["Norte", "Sur"]);
        assert!(clean.axes.is_empty());
        let scale = FieldDef {
            kind: FieldKind::Scale,
            ..raw
        };
        assert_eq!(scale.cleaned().unwrap().axes, ["Magia"]);
    }

    #[test]
    fn invalid_definitions_and_overfull_templates_are_rejected() {
        let mut state = SheetTemplates::default();
        for bad in [
            field("custom-1", "  ", FieldKind::Text),
            field("../x", "Deuda", FieldKind::Text),
            field("custom-1", "Bando", FieldKind::Option),
        ] {
            assert!(state.set(ANTAGONIST, None, vec![bad]).is_err());
        }
        let six = template(&["a", "b", "c", "d", "e", "f"], &[]);
        assert!(state.set(ANTAGONIST, Some(six), vec![]).is_err());
        assert_eq!(state, SheetTemplates::default());
    }

    #[test]
    fn custom_fields_nobody_uses_are_dropped() {
        let mut state = SheetTemplates::default();
        let defs = [
            "custom-in-sheet",
            "custom-in-template",
            "custom-lost",
            "goal",
        ]
        .map(|id| field(id, id, FieldKind::Text));
        let place = SheetType::World(WorldCategory::Place);
        let uses = template(&["custom-in-template"], &[]);
        state.set(place, Some(uses), defs.to_vec()).unwrap();
        state.prune(|id| id == "custom-in-sheet");
        let left: Vec<_> = state.fields.iter().map(|f| f.id.as_str()).collect();
        assert_eq!(left, ["custom-in-sheet", "custom-in-template", "goal"]);
    }

    #[test]
    fn a_kind_from_a_newer_version_reads_as_text() {
        let def: FieldDef =
            serde_json::from_str(r#"{"id":"custom-1","label":"X","kind":"map"}"#).unwrap();
        assert_eq!(def.kind, FieldKind::Text);
    }
}
